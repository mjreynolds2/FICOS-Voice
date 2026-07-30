import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { applyTestMigrations } from "@/lib/test/database";

const BEFORE_TRUST_MIGRATION =
  "20260728043000_enforce_verified_inbox_eligibility";
const MILESTONE_5_MIGRATION = "20260727212800_policy_operations_immutability";
const TRUST_MIGRATION = "20260728050000_trusted_atomic_webhook_intake";
const paths: string[] = [];

afterEach(async () => {
  await Promise.all(
    paths.splice(0).map((file) => unlink(file).catch(() => undefined)),
  );
});

describe("Milestone 5 through hardened Milestone 6 upgrade", () => {
  it("rolls the trust-table rebuild back completely after a forced failure", async () => {
    const file = path.join(
      tmpdir(),
      `ficos-upgrade-rollback-${randomUUID()}.db`,
    );
    paths.push(file);
    await applyTestMigrations(file, { through: BEFORE_TRUST_MIGRATION });
    const sqlite = new Database(file);
    sqlite.exec(`
      INSERT INTO "Agency" (
        "id", "name", "slug", "timezone", "createdAt", "updatedAt"
      ) VALUES (
        'agency-rollback', 'Rollback Agency', 'rollback-agency',
        'America/Chicago', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      );
      INSERT INTO "InboxMessage" (
        "id", "agencyId", "providerKind", "externalEventId", "eventType",
        "payload", "headers", "status", "signatureVerified", "replayKey",
        "idempotencyKey", "requestId", "conversationId", "traceId", "updatedAt"
      ) VALUES (
        'rollback-inbox', 'agency-rollback', 'CRM', 'evt-rollback', 'LEGACY',
        '{}', '{}', 'REJECTED', false, 'replay-rollback', 'idem-rollback',
        'req-rollback', 'conv-rollback', 'trace-rollback', CURRENT_TIMESTAMP
      );
    `);
    const source = await readFile(
      path.join(
        process.cwd(),
        "prisma",
        "migrations",
        TRUST_MIGRATION,
        "migration.sql",
      ),
      "utf8",
    );
    expect(source).toContain("BEGIN IMMEDIATE;");
    expect(source).toContain("COMMIT;");
    const forcedFailure = source.replace(
      "PRAGMA foreign_key_check;",
      "THIS_STATEMENT_MUST_FAIL;\nPRAGMA foreign_key_check;",
    );
    expect(() => sqlite.exec(forcedFailure)).toThrow();
    if (sqlite.inTransaction) sqlite.exec("ROLLBACK");

    expect(
      sqlite
        .prepare(`SELECT name FROM "Agency" WHERE id = 'agency-rollback'`)
        .pluck()
        .get(),
    ).toBe("Rollback Agency");
    expect(
      sqlite
        .prepare(
          `SELECT status FROM "InboxMessage" WHERE id = 'rollback-inbox'`,
        )
        .pluck()
        .get(),
    ).toBe("REJECTED");
    expect(
      sqlite
        .prepare(
          `SELECT count(*) FROM sqlite_master
            WHERE type = 'table' AND name = 'RuntimeSchemaMetadata'`,
        )
        .pluck()
        .get(),
    ).toBe(0);
    sqlite.close();
  });

  it("preserves agency data and explicitly quarantines malformed legacy inbox history", async () => {
    const file = path.join(tmpdir(), `ficos-upgrade-${randomUUID()}.db`);
    paths.push(file);
    await applyTestMigrations(file, { through: BEFORE_TRUST_MIGRATION });
    const sqlite = new Database(file);
    sqlite.exec(`
      INSERT INTO "Agency" (
        "id", "name", "slug", "timezone", "createdAt", "updatedAt"
      ) VALUES (
        'agency-legacy', 'Legacy Texas Agency', 'legacy-texas',
        'America/Chicago', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      );
      INSERT INTO "InboxMessage" (
        "id", "agencyId", "providerKind", "externalEventId", "eventType",
        "payload", "headers", "status", "signatureVerified", "replayKey",
        "idempotencyKey", "requestId", "conversationId", "traceId", "updatedAt"
      ) VALUES (
        'legacy-processed', 'agency-legacy', 'CRM', 'evt-legacy', 'LEGACY',
        '{}', '{}', 'PROCESSED', true, 'replay-legacy', 'idem-legacy',
        'req-legacy', 'conv-legacy', 'trace-legacy', CURRENT_TIMESTAMP
      );
      INSERT INTO "InboxMessage" (
        "id", "agencyId", "providerKind", "externalEventId", "eventType",
        "payload", "headers", "status", "signatureVerified", "replayKey",
        "idempotencyKey", "requestId", "conversationId", "traceId", "updatedAt"
      ) VALUES (
        'legacy-rejected', 'agency-legacy', 'CRM', 'evt-rejected', 'LEGACY',
        '{}', '{}', 'REJECTED', false, 'replay-rejected', 'idem-rejected',
        'req-rejected', 'conv-rejected', 'trace-rejected', CURRENT_TIMESTAMP
      );
    `);
    sqlite.close();

    await applyTestMigrations(file, { after: BEFORE_TRUST_MIGRATION });
    const upgraded = new Database(file, { readonly: true });
    const agency = upgraded
      .prepare(`SELECT name FROM "Agency" WHERE id = 'agency-legacy'`)
      .get() as { name: string };
    const rows = upgraded
      .prepare(
        `SELECT id, status, legacyStatus, signatureVerified, failureCode
           FROM "InboxMessage"
          ORDER BY id`,
      )
      .all() as Array<Record<string, unknown>>;
    expect(agency.name).toBe("Legacy Texas Agency");
    expect(rows).toEqual([
      {
        id: "legacy-processed",
        status: "QUARANTINED",
        legacyStatus: "PROCESSED",
        signatureVerified: 0,
        failureCode: "LEGACY_UNVERIFIED",
      },
      {
        id: "legacy-rejected",
        status: "REJECTED",
        legacyStatus: "REJECTED",
        signatureVerified: 0,
        failureCode: "SIGNATURE_REJECTED",
      },
    ]);
    expect(
      upgraded
        .prepare(
          `SELECT value FROM "RuntimeSchemaMetadata" WHERE key = 'schemaVersion'`,
        )
        .pluck()
        .get(),
    ).toBe("milestone-6.5");
    upgraded.close();
  });

  it("applies the complete ordered migration chain to an empty Milestone 5-compatible database", async () => {
    const file = path.join(tmpdir(), `ficos-fresh-${randomUUID()}.db`);
    paths.push(file);
    await expect(
      applyTestMigrations(file, { through: MILESTONE_5_MIGRATION }),
    ).resolves.toBeUndefined();
    await expect(
      applyTestMigrations(file, { after: MILESTONE_5_MIGRATION }),
    ).resolves.toBeUndefined();
    const sqlite = new Database(file, { readonly: true });
    expect(
      sqlite
        .prepare(
          `SELECT count(*) FROM sqlite_master
            WHERE name IN (
              'WebhookVerificationEvidence',
              'TrustedWebhookVerifierRegistration',
              'RuntimeSchemaMetadata'
            )`,
        )
        .pluck()
        .get(),
    ).toBe(3);
    expect(TRUST_MIGRATION).toBe(
      "20260728050000_trusted_atomic_webhook_intake",
    );
    sqlite.close();
  });
});
