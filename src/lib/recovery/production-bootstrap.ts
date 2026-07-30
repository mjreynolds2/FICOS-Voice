import { lstat, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type {
  PrismaClient,
  TrustedWebhookVerifierRegistration,
} from "@/generated/prisma/client";
import {
  DatabaseOwnershipUnverifiableError,
  FatalStartupError,
} from "@/lib/commands/errors";
import { type RuntimeConfig } from "@/lib/config/runtime-config";
import { loadProductionCompositionFromEnvironment } from "@/lib/config/production-composition";
import { DurableJobService } from "@/lib/jobs/job-service";
import { InboxOutboxService } from "@/lib/messaging/inbox-outbox";
import { secureId } from "@/lib/security/ids";

export const SUPPORTED_RUNTIME_SCHEMA_VERSION = "milestone-6.5";
export const REQUIRED_MIGRATION =
  "20260728070000_inbox_completion_lease_enforcement";
export const REQUIRED_MIGRATIONS = Object.freeze([
  "20260725195228_initial",
  "20260727000419_texas_business_operations",
  "20260727003919_texas_decision_engine",
  "20260727004100_decision_plan_immutability",
  "20260727010936_ava_operating_framework",
  "20260727011100_ava_framework_immutability",
  "20260727011924_ava_policy_category",
  "20260727212601_policy_operations_provider_architecture",
  "20260727212800_policy_operations_immutability",
  "20260728023943_production_readiness",
  "20260728032945_production_readiness_review_hardening",
  "20260728035949_verified_inbox_and_message_claim_fencing",
  "20260728043000_enforce_verified_inbox_eligibility",
  "20260728050000_trusted_atomic_webhook_intake",
  "20260728060000_release_trust_integrity",
  REQUIRED_MIGRATION,
]);

const REQUIRED_TABLES = [
  "DurableJob",
  "InboxMessage",
  "OutboxMessage",
  "WebhookReplayRecord",
  "WebhookVerificationEvidence",
  "WebhookIntakeReceipt",
  "TrustedWebhookVerifierRegistration",
  "RuntimeSchemaMetadata",
] as const;
const REQUIRED_INDEXES = [
  "DurableJob_status_scheduledAt_priority_idx",
  "DurableJob_agencyScopeKey_queueName_jobType_idempotencyKey_key",
  "DurableJob_leaseExpiresAt_idx",
  "InboxMessage_agencyScopeKey_idempotencyKey_key",
  "InboxMessage_intakeReceiptId_key",
  "InboxMessage_agencyScopeKey_providerKind_externalEventId_key",
  "InboxMessage_status_nextAttemptAt_idx",
  "InboxMessage_status_processingLeaseExpiresAt_idx",
  "InboxMessage_processingClaimToken_processingGeneration_idx",
  "OutboxMessage_agencyScopeKey_providerKind_messageType_idempotencyKey_key",
  "OutboxMessage_status_scheduledAt_idx",
  "OutboxMessage_status_deliveryLeaseExpiresAt_idx",
  "OutboxMessage_deliveryClaimToken_deliveryGeneration_idx",
  "WebhookVerificationEvidence_agencyScopeKey_replayIdentity_key",
  "WebhookVerificationEvidence_inboxBindingId_key",
  "WebhookReplayRecord_agencyScopeKey_providerKind_replayKey_key",
  "WebhookReplayRecord_expiresAt_idx",
  "WebhookIntakeReceipt_replayRecordId_key",
  "WebhookIntakeReceipt_verificationEvidenceId_key",
  "WebhookIntakeReceipt_inboxId_key",
  "WebhookIntakeReceipt_intakeNonce_key",
] as const;
const REQUIRED_TRIGGERS = [
  "DurableJobAttempt_prevent_update",
  "DurableJobAttempt_prevent_delete",
  "InboxMessageAttempt_prevent_update",
  "InboxMessageAttempt_prevent_delete",
  "DeadLetterJob_prevent_update",
  "DeadLetterJob_prevent_delete",
  "TraceEvent_prevent_update",
  "TraceEvent_prevent_delete",
  "MetricEvent_prevent_update",
  "MetricEvent_prevent_delete",
  "SystemAuditEvent_prevent_update",
  "SystemAuditEvent_prevent_delete",
  "InboxMessage_require_intake_receipt_insert",
  "InboxMessage_require_intake_receipt_update",
  "InboxMessage_trusted_fields_immutable",
  "InboxMessage_terminal_states",
  "InboxMessage_legal_state_graph",
  "InboxMessage_processing_claim_transition",
  "InboxMessage_processing_claim_immutable",
  "InboxMessage_processing_completion_transition",
  "InboxMessage_bound_record_prevent_delete",
  "WebhookIntakeReceipt_require_complete_binding",
  "WebhookIntakeReceipt_prevent_update",
  "WebhookIntakeReceipt_prevent_delete",
  "WebhookReplayRecord_bound_prevent_update",
  "WebhookReplayRecord_bound_prevent_delete",
  "WebhookVerificationEvidence_prevent_update",
  "WebhookVerificationEvidence_prevent_delete",
  "WebhookVerificationEvidence_require_replay_binding",
  "TrustedWebhookVerifierRegistration_prevent_update",
  "TrustedWebhookVerifierRegistration_prevent_delete",
] as const;
const EXECUTABLE_INBOX_STATES = [
  "VALIDATED",
  "PROCESSING",
  "RETRY_SCHEDULED",
  "PROCESSED",
  "FAILED",
  "DEAD_LETTER",
] as const;

const PROBE_ROLLBACK = Symbol("production-invariant-probe-rollback");

let bootstrapComplete = false;
let bootstrapOperation: Promise<void> | undefined;

export function productionBootstrapComplete(): boolean {
  return bootstrapComplete;
}

export type ValidatedProductionDatabasePath = Readonly<{
  canonicalPath: string;
  device: bigint;
  inode: bigint;
}>;

async function rejectSymlinkedPathComponents(databasePath: string) {
  const parsed = path.parse(databasePath);
  let current = parsed.root;
  const components = databasePath
    .slice(parsed.root.length)
    .split(path.sep)
    .filter(Boolean);
  for (const component of components) {
    current = path.join(current, component);
    const entry = await lstat(current);
    if (entry.isSymbolicLink()) {
      throw new FatalStartupError(
        "Production database paths must not contain symbolic links.",
        { pathComponent: path.basename(current) },
      );
    }
    if (current !== databasePath && !entry.isDirectory()) {
      throw new FatalStartupError(
        "A production database path component is not a directory.",
        { pathComponent: path.basename(current) },
      );
    }
    if (
      current !== databasePath &&
      (entry.mode & 0o022) !== 0 &&
      (entry.mode & 0o1000) === 0
    ) {
      throw new FatalStartupError(
        "A production database ancestor directory has unsafe write permissions.",
        {
          pathComponent: path.basename(current),
          mode: (entry.mode & 0o7777).toString(8),
        },
      );
    }
  }
}

export async function validateProductionDatabasePath(
  databaseUrl: string,
): Promise<ValidatedProductionDatabasePath> {
  if (!databaseUrl.startsWith("file:") || databaseUrl === "file::memory:") {
    throw new FatalStartupError(
      "Production SQLite requires an explicit service-owned database file.",
    );
  }
  const withoutScheme = databaseUrl.slice("file:".length).split("?")[0]!;
  const databasePath = path.resolve(withoutScheme);
  await rejectSymlinkedPathComponents(databasePath);
  const canonicalPath = await realpath(databasePath);
  if (canonicalPath !== databasePath) {
    throw new FatalStartupError(
      "Production database paths must resolve without indirection.",
      { databaseFile: path.basename(databasePath) },
    );
  }
  const [file, directory, finalPathEntry] = await Promise.all([
    stat(canonicalPath, { bigint: true }),
    stat(path.dirname(canonicalPath), { bigint: true }),
    lstat(databasePath, { bigint: true }),
  ]);
  if (typeof process.getuid !== "function") {
    throw new DatabaseOwnershipUnverifiableError();
  }
  let currentUser: number;
  try {
    currentUser = process.getuid();
  } catch {
    throw new DatabaseOwnershipUnverifiableError();
  }
  if (!Number.isSafeInteger(currentUser) || currentUser < 0) {
    throw new DatabaseOwnershipUnverifiableError();
  }
  const unsafeWriteBits = 0o022n;
  if (
    !file.isFile() ||
    finalPathEntry.isSymbolicLink() ||
    file.dev !== finalPathEntry.dev ||
    file.ino !== finalPathEntry.ino ||
    file.uid !== BigInt(currentUser) ||
    directory.uid !== BigInt(currentUser) ||
    (file.mode & unsafeWriteBits) !== 0n ||
    (directory.mode & unsafeWriteBits) !== 0n
  ) {
    throw new FatalStartupError(
      "Production database ownership or write permissions are unsafe.",
      {
        databaseFile: path.basename(canonicalPath),
        fileMode: (file.mode & 0o777n).toString(8),
        directoryMode: (directory.mode & 0o777n).toString(8),
      },
    );
  }
  return Object.freeze({
    canonicalPath,
    device: file.dev,
    inode: file.ino,
  });
}

export function assertProductionDatabaseIdentity(
  expected: ValidatedProductionDatabasePath,
  actual: ValidatedProductionDatabasePath,
): void {
  if (
    expected.canonicalPath !== actual.canonicalPath ||
    expected.device !== actual.device ||
    expected.inode !== actual.inode
  ) {
    throw new FatalStartupError(
      "The production database target changed during startup validation.",
    );
  }
}

async function requireSqliteObjects(
  db: PrismaClient,
  type: "table" | "index" | "trigger",
  names: readonly string[],
): Promise<void> {
  const rows = await db.$queryRawUnsafe<Array<{ name: string }>>(
    `SELECT name FROM sqlite_master WHERE type = ?`,
    type,
  );
  const present = new Set(rows.map((row) => row.name));
  const missing = names.filter((name) => !present.has(name));
  if (missing.length) {
    throw new FatalStartupError(`Required database ${type}s are missing.`, {
      missing,
    });
  }
}

async function expectDatabaseRejection(
  operation: () => Promise<unknown>,
  invariant: string,
): Promise<void> {
  try {
    await operation();
  } catch {
    return;
  }
  throw new FatalStartupError(
    `The live database did not enforce the ${invariant} invariant.`,
    { invariant },
  );
}

async function probeProductionDatabaseBehavior(
  db: PrismaClient,
  config: Pick<
    RuntimeConfig,
    "WEBHOOK_VERIFIER_ID" | "WEBHOOK_VERIFIER_CONFIG_VERSION"
  > & { configurationFingerprint: string },
): Promise<void> {
  try {
    await db.$transaction(async (transaction) => {
      const probeRoot = secureId("startup_invariant");
      const now = new Date();
      const future = new Date(now.getTime() + 60_000).toISOString();

      for (const [index, status] of EXECUTABLE_INBOX_STATES.entries()) {
        const id = `${probeRoot}_insert_${index}`;
        await expectDatabaseRejection(
          () =>
            transaction.$executeRawUnsafe(
              `INSERT INTO "InboxMessage" (
                "id", "agencyScopeKey", "providerKind", "externalEventId",
                "eventType", "payload", "headers", "status",
                "signatureVerified", "replayKey", "idempotencyKey",
                "requestId", "conversationId", "traceId", "updatedAt"
              ) VALUES (?, ?, 'CRM', ?, 'STARTUP_PROBE', '{}', '{}', ?,
                false, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
              id,
              `${probeRoot}_scope`,
              `${probeRoot}_event_${index}`,
              status,
              `${probeRoot}_replay_${index}`,
              `${probeRoot}_idempotency_${index}`,
              probeRoot,
              probeRoot,
              probeRoot,
            ),
          `unsigned ${status} insert`,
        );

        const receivedId = `${probeRoot}_update_${index}`;
        await transaction.$executeRawUnsafe(
          `INSERT INTO "InboxMessage" (
            "id", "agencyScopeKey", "providerKind", "externalEventId",
            "eventType", "payload", "headers", "status",
            "signatureVerified", "replayKey", "idempotencyKey",
            "requestId", "conversationId", "traceId", "updatedAt"
          ) VALUES (?, ?, 'CRM', ?, 'STARTUP_PROBE', '{}', '{}', 'RECEIVED',
            false, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          receivedId,
          `${probeRoot}_scope`,
          `${probeRoot}_received_event_${index}`,
          `${probeRoot}_received_replay_${index}`,
          `${probeRoot}_received_idempotency_${index}`,
          probeRoot,
          probeRoot,
          probeRoot,
        );
        await expectDatabaseRejection(
          () =>
            transaction.$executeRawUnsafe(
              `UPDATE "InboxMessage" SET "status" = ? WHERE "id" = ?`,
              status,
              receivedId,
            ),
          `unsigned RECEIVED-to-${status} update`,
        );
      }

      const replayId = `${probeRoot}_replay`;
      const evidenceId = `${probeRoot}_evidence`;
      const receiptId = `${probeRoot}_receipt`;
      const inboxId = `${probeRoot}_trusted_inbox`;
      const agencyScopeKey = `${probeRoot}_agency_scope`;
      const externalEventId = `${probeRoot}_provider_event`;
      const replayIdentity = `${probeRoot}_replay_identity`;
      const exactHash = "a".repeat(64);
      const processingHash = "b".repeat(64);
      const intakeNonce = `${probeRoot}_nonce`;
      const processingClaimToken = `${probeRoot}_claim`;
      const processingWorkerId = `${probeRoot}_worker`;

      await transaction.$executeRawUnsafe(
        `INSERT INTO "WebhookReplayRecord" (
          "id", "providerKind", "agencyScopeKey", "verifierId",
          "verifierConfigVersion", "replayKey", "signatureHash", "expiresAt"
        ) VALUES (?, 'CRM', ?, ?, ?, ?, ?, ?)`,
        replayId,
        agencyScopeKey,
        config.WEBHOOK_VERIFIER_ID,
        config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        replayIdentity,
        "c".repeat(64),
        future,
      );
      const replayBinding = await transaction.$queryRawUnsafe<
        Array<{ matches: number }>
      >(
        `SELECT COUNT(*) AS matches
           FROM "WebhookReplayRecord" replay
           JOIN "TrustedWebhookVerifierRegistration" verifier
             ON verifier."verifierId" = ?
            AND verifier."configVersion" = ?
            AND verifier."providerKind" = 'CRM'
            AND verifier."configurationFingerprint" = ?
            AND verifier."enabled" = true
          WHERE replay."agencyScopeKey" = ?
            AND replay."providerKind" = 'CRM'
            AND replay."verifierId" = ?
            AND replay."verifierConfigVersion" = ?
            AND replay."replayKey" = ?`,
        config.WEBHOOK_VERIFIER_ID,
        config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        config.configurationFingerprint,
        agencyScopeKey,
        config.WEBHOOK_VERIFIER_ID,
        config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        replayIdentity,
      );
      if (Number(replayBinding[0]?.matches ?? 0) !== 1) {
        throw new FatalStartupError(
          "The verifier registration did not bind to the replay probe.",
        );
      }
      await transaction.$executeRawUnsafe(
        `INSERT INTO "WebhookVerificationEvidence" (
          "id", "agencyScopeKey", "providerKind", "providerEventId",
          "verifierId", "verifierConfigVersion", "configurationFingerprint",
          "signatureVersion", "signedTimestamp", "exactSignedPayloadHash",
          "processingPayloadHash", "replayIdentity", "inboxBindingId",
          "intakeNonce", "verifiedAt"
        ) VALUES (?, ?, 'CRM', ?, ?, ?, ?, 'v1', ?, ?, ?, ?, ?, ?, ?)`,
        evidenceId,
        agencyScopeKey,
        externalEventId,
        config.WEBHOOK_VERIFIER_ID,
        config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        config.configurationFingerprint,
        now.toISOString(),
        exactHash,
        processingHash,
        replayIdentity,
        inboxId,
        intakeNonce,
        now.toISOString(),
      );
      await transaction.$executeRawUnsafe(
        `INSERT INTO "WebhookIntakeReceipt" (
          "id", "agencyScopeKey", "providerKind", "externalEventId",
          "replayRecordId", "verificationEvidenceId", "inboxId",
          "verifierId", "verifierConfigVersion", "configurationFingerprint",
          "exactSignedPayloadHash", "processingPayloadHash", "replayIdentity",
          "intakeNonce"
        ) VALUES (?, ?, 'CRM', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        receiptId,
        agencyScopeKey,
        externalEventId,
        replayId,
        evidenceId,
        inboxId,
        config.WEBHOOK_VERIFIER_ID,
        config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        config.configurationFingerprint,
        exactHash,
        processingHash,
        replayIdentity,
        intakeNonce,
      );
      await transaction.$executeRawUnsafe(
        `INSERT INTO "InboxMessage" (
          "id", "agencyScopeKey", "providerKind", "externalEventId",
          "eventType", "payload", "headers", "status",
          "signatureVerified", "verificationEvidenceId", "intakeReceiptId",
          "verifierId", "verifierConfigVersion", "exactSignedPayloadHash",
          "processingPayloadHash", "evidenceReplayIdentity", "replayKey",
          "idempotencyKey", "requestId", "conversationId", "traceId",
          "attemptCount", "maxAttempts", "updatedAt"
        ) VALUES (?, ?, 'CRM', ?, 'STARTUP_PROBE', '{}', '{}', 'VALIDATED',
          true, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 3,
          CURRENT_TIMESTAMP)`,
        inboxId,
        agencyScopeKey,
        externalEventId,
        evidenceId,
        receiptId,
        config.WEBHOOK_VERIFIER_ID,
        config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        exactHash,
        processingHash,
        replayIdentity,
        replayIdentity,
        `${probeRoot}_trusted_idempotency`,
        probeRoot,
        probeRoot,
        probeRoot,
      );

      await transaction.$executeRawUnsafe("SAVEPOINT bootstrap_completion");
      await transaction.$executeRawUnsafe(
        `UPDATE "InboxMessage"
            SET "status" = 'PROCESSING',
                "processingClaimToken" = ?,
                "processingWorkerId" = ?,
                "processingStartedAt" = CURRENT_TIMESTAMP,
                "processingLeaseExpiresAt" = ?,
                "processingGeneration" = "processingGeneration" + 1
          WHERE "id" = ?`,
        processingClaimToken,
        processingWorkerId,
        future,
        inboxId,
      );

      await expectDatabaseRejection(
        () =>
          transaction.$executeRawUnsafe(
            `UPDATE "InboxMessage"
                SET "status" = 'PROCESSED',
                    "attemptCount" = "attemptCount" + 1,
                    "processingClaimToken" = NULL,
                    "processingResultClaimToken" = ?,
                    "processingWorkerId" = NULL,
                    "processingStartedAt" = NULL,
                    "processingLeaseExpiresAt" = NULL,
                    "processingGeneration" = "processingGeneration" + 1
              WHERE "id" = ?`,
            processingClaimToken,
            inboxId,
          ),
        "inbox completion generation fencing",
      );

      await transaction.$executeRawUnsafe(
        `UPDATE "InboxMessage"
            SET "status" = 'PROCESSED',
                "processedAt" = CURRENT_TIMESTAMP,
                "attemptCount" = "attemptCount" + 1,
                "processingClaimToken" = NULL,
                "processingResultClaimToken" = ?,
                "processingWorkerId" = NULL,
                "processingStartedAt" = NULL,
                "processingLeaseExpiresAt" = NULL
          WHERE "id" = ?`,
        processingClaimToken,
        inboxId,
      );
      await transaction.$executeRawUnsafe(
        "ROLLBACK TO SAVEPOINT bootstrap_completion",
      );
      await transaction.$executeRawUnsafe(
        "RELEASE SAVEPOINT bootstrap_completion",
      );

      await transaction.$executeRawUnsafe(
        `UPDATE "InboxMessage"
            SET "status" = 'PROCESSING',
                "processingClaimToken" = ?,
                "processingWorkerId" = ?,
                "processingStartedAt" = CURRENT_TIMESTAMP,
                "processingLeaseExpiresAt" =
                  strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 second'),
                "processingGeneration" = "processingGeneration" + 1
          WHERE "id" = ?`,
        processingClaimToken,
        processingWorkerId,
        inboxId,
      );
      await expectDatabaseRejection(
        () =>
          transaction.$executeRawUnsafe(
            `UPDATE "InboxMessage"
                SET "status" = 'PROCESSED',
                    "processedAt" = CURRENT_TIMESTAMP,
                    "attemptCount" = "attemptCount" + 1,
                    "processingClaimToken" = NULL,
                    "processingResultClaimToken" = ?,
                    "processingWorkerId" = NULL,
                    "processingStartedAt" = NULL,
                    "processingLeaseExpiresAt" = NULL
              WHERE "id" = ?`,
            processingClaimToken,
            inboxId,
          ),
        "expired inbox completion fencing",
      );

      await transaction.$executeRawUnsafe(
        `UPDATE "InboxMessage"
            SET "status" = 'DEAD_LETTER',
                "attemptCount" = "attemptCount" + 1,
                "processingClaimToken" = NULL,
                "processingResultClaimToken" = ?,
                "processingWorkerId" = NULL,
                "processingStartedAt" = NULL,
                "processingLeaseExpiresAt" = NULL,
                "failureCode" = 'RETRY_EXHAUSTED'
          WHERE "id" = ?`,
        processingClaimToken,
        inboxId,
      );

      const immutableMutations: ReadonlyArray<
        readonly [string, string, unknown]
      > = [
        ["agencyScopeKey", "tenant", `${agencyScopeKey}_changed`],
        ["providerKind", "provider", "TELEPHONY"],
        ["externalEventId", "event ID", `${externalEventId}_changed`],
        ["payload", "payload", '{"changed":true}'],
        ["replayKey", "replay key", `${replayIdentity}_changed`],
        [
          "evidenceReplayIdentity",
          "replay identity",
          `${replayIdentity}_changed`,
        ],
        ["exactSignedPayloadHash", "exact payload hash", "d".repeat(64)],
        ["processingPayloadHash", "processing payload hash", "e".repeat(64)],
        ["verificationEvidenceId", "evidence ID", `${evidenceId}_changed`],
        ["intakeReceiptId", "receipt ID", `${receiptId}_changed`],
        ["verifierId", "verifier ID", `${config.WEBHOOK_VERIFIER_ID}.changed`],
        [
          "verifierConfigVersion",
          "verifier version",
          `${config.WEBHOOK_VERIFIER_CONFIG_VERSION}.changed`,
        ],
      ];
      for (const [column, label, value] of immutableMutations) {
        await expectDatabaseRejection(
          () =>
            transaction.$executeRawUnsafe(
              `UPDATE "InboxMessage" SET "${column}" = ? WHERE "id" = ?`,
              value,
              inboxId,
            ),
          `trusted inbox ${label} immutability`,
        );
      }

      for (const reopenedStatus of [
        "RECEIVED",
        "VALIDATED",
        "PROCESSING",
        "RETRY_SCHEDULED",
      ]) {
        await expectDatabaseRejection(
          () =>
            transaction.$executeRawUnsafe(
              `UPDATE "InboxMessage" SET "status" = ? WHERE "id" = ?`,
              reopenedStatus,
              inboxId,
            ),
          `terminal inbox reopening to ${reopenedStatus}`,
        );
      }

      await expectDatabaseRejection(
        () =>
          transaction.$executeRawUnsafe(
            `INSERT INTO "InboxMessage" (
              "id", "agencyScopeKey", "providerKind", "externalEventId",
              "eventType", "payload", "headers", "status",
              "signatureVerified", "verificationEvidenceId", "intakeReceiptId",
              "verifierId", "verifierConfigVersion", "exactSignedPayloadHash",
              "processingPayloadHash", "evidenceReplayIdentity", "replayKey",
              "idempotencyKey", "requestId", "conversationId", "traceId",
              "updatedAt"
            ) SELECT ?, "agencyScopeKey", "providerKind", "externalEventId",
              "eventType", "payload", "headers", 'VALIDATED',
              "signatureVerified", "verificationEvidenceId", "intakeReceiptId",
              "verifierId", "verifierConfigVersion", "exactSignedPayloadHash",
              "processingPayloadHash", "evidenceReplayIdentity", "replayKey",
              ?, "requestId", "conversationId", "traceId", CURRENT_TIMESTAMP
            FROM "InboxMessage" WHERE "id" = ?`,
            `${inboxId}_reuse`,
            `${probeRoot}_reuse_idempotency`,
            inboxId,
          ),
        "receipt and evidence one-to-one reuse",
      );
      await expectDatabaseRejection(
        () =>
          transaction.$executeRawUnsafe(
            `UPDATE "WebhookVerificationEvidence"
                SET "signedTimestamp" = ?
              WHERE "id" = ?`,
            new Date(now.getTime() - 1_000).toISOString(),
            evidenceId,
          ),
        "webhook verification evidence immutability",
      );
      await expectDatabaseRejection(
        () =>
          transaction.$executeRawUnsafe(
            `UPDATE "WebhookIntakeReceipt"
                SET "externalEventId" = ?
              WHERE "id" = ?`,
            `${externalEventId}_changed`,
            receiptId,
          ),
        "webhook intake receipt immutability",
      );
      for (const [table, id] of [
        ["WebhookVerificationEvidence", evidenceId],
        ["WebhookIntakeReceipt", receiptId],
        ["WebhookReplayRecord", replayId],
      ] as const) {
        await expectDatabaseRejection(
          () =>
            transaction.$executeRawUnsafe(
              `DELETE FROM "${table}" WHERE "id" = ?`,
              id,
            ),
          `${table} immutability`,
        );
      }

      for (const tenant of ["one", "two"]) {
        await transaction.$executeRawUnsafe(
          `INSERT INTO "InboxMessage" (
            "id", "agencyScopeKey", "providerKind", "externalEventId",
            "eventType", "payload", "headers", "status",
            "signatureVerified", "replayKey", "idempotencyKey",
            "requestId", "conversationId", "traceId", "updatedAt"
          ) VALUES (?, ?, 'CRM', ?, 'STARTUP_PROBE', '{}', '{}',
            'QUARANTINED', false, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          `${probeRoot}_${tenant}`,
          `${probeRoot}_tenant_${tenant}`,
          `${probeRoot}_shared_event`,
          `${probeRoot}_quarantined_${tenant}`,
          `${probeRoot}_shared_idempotency`,
          probeRoot,
          probeRoot,
          probeRoot,
        );
      }

      throw PROBE_ROLLBACK;
    });
  } catch (error) {
    if (error === PROBE_ROLLBACK) {
      return;
    }
    throw error;
  }
}

export async function inspectProductionDatabase(
  db: PrismaClient,
  config: Pick<
    RuntimeConfig,
    "WEBHOOK_VERIFIER_ID" | "WEBHOOK_VERIFIER_CONFIG_VERSION"
  > & {
    registrationMatches: (
      registration: TrustedWebhookVerifierRegistration | null,
    ) => boolean;
  },
): Promise<void> {
  await db.$queryRaw`SELECT 1`;
  const migrations = await db.$queryRawUnsafe<
    Array<{
      migration_name: string;
      finished_at: string | null;
      rolled_back_at: string | null;
    }>
  >(
    `SELECT migration_name, finished_at, rolled_back_at
       FROM "_prisma_migrations"`,
  );
  const applied = new Set(
    migrations
      .filter((row) => row.finished_at && !row.rolled_back_at)
      .map((row) => row.migration_name),
  );
  const missingMigrations = REQUIRED_MIGRATIONS.filter(
    (migration) => !applied.has(migration),
  );
  const incompleteMigrations = migrations
    .filter((row) => !row.finished_at && !row.rolled_back_at)
    .map((row) => row.migration_name);
  if (missingMigrations.length || incompleteMigrations.length) {
    throw new FatalStartupError(
      "Required production database migrations are pending or incomplete.",
      { missingMigrations, incompleteMigrations },
    );
  }
  const schema = await db.runtimeSchemaMetadata.findUnique({
    where: { key: "schemaVersion" },
  });
  if (schema?.value !== SUPPORTED_RUNTIME_SCHEMA_VERSION) {
    throw new FatalStartupError("The database schema version is unsupported.", {
      expected: SUPPORTED_RUNTIME_SCHEMA_VERSION,
      actual: schema?.value ?? null,
    });
  }
  await requireSqliteObjects(db, "table", REQUIRED_TABLES);
  await requireSqliteObjects(db, "index", REQUIRED_INDEXES);
  await requireSqliteObjects(db, "trigger", REQUIRED_TRIGGERS);

  const verifier = await db.trustedWebhookVerifierRegistration.findUnique({
    where: {
      verifierId_configVersion: {
        verifierId: config.WEBHOOK_VERIFIER_ID,
        configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
      },
    },
  });
  if (!config.registrationMatches(verifier)) {
    throw new FatalStartupError(
      "The configured webhook verifier is not production-approved in the database.",
      {
        verifierId: config.WEBHOOK_VERIFIER_ID,
        configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
      },
    );
  }

  await probeProductionDatabaseBehavior(db, {
    WEBHOOK_VERIFIER_ID: config.WEBHOOK_VERIFIER_ID,
    WEBHOOK_VERIFIER_CONFIG_VERSION: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
    configurationFingerprint: verifier!.configurationFingerprint!,
  });
}

async function performProductionBootstrap(input: {
  db: PrismaClient;
  now?: Date;
}): Promise<void> {
  let stage = "configuration";
  try {
    const composition = loadProductionCompositionFromEnvironment();
    const config = composition.runtimeConfig;
    if (config.APP_ENV !== "production" || config.NODE_ENV !== "production") {
      throw new FatalStartupError(
        "Production bootstrap requires explicit matching production environments.",
      );
    }
    const registry = composition.webhookVerifierRegistry;
    stage = "database-permissions";
    await validateProductionDatabasePath(config.DATABASE_URL);
    stage = "verifier-provisioning";
    await composition.provisionWebhookVerifierRegistration(input.db);
    stage = "database-invariants";
    await inspectProductionDatabase(input.db, {
      WEBHOOK_VERIFIER_ID: config.WEBHOOK_VERIFIER_ID,
      WEBHOOK_VERIFIER_CONFIG_VERSION: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
      registrationMatches: composition.webhookVerifierRegistrationMatches,
    });
    stage = "recovery";
    const now = input.now ?? new Date();
    await new DurableJobService(input.db, {
      baseBackoffMs: config.JOB_BASE_BACKOFF_MS,
    }).recoverExpiredLeases(now);
    const messaging = new InboxOutboxService(input.db, {
      baseBackoffMs: config.JOB_BASE_BACKOFF_MS,
      verifierRegistry: registry,
    });
    await messaging.recoverExpiredInboxClaims(now);
    await messaging.recoverExpiredOutboxClaims(now);
    bootstrapComplete = true;
  } catch (error) {
    if (error instanceof FatalStartupError) {
      throw error;
    }
    throw new FatalStartupError(
      "Production startup safety verification failed.",
      {
        errorClass: error instanceof Error ? error.name : "UnknownError",
        stage,
      },
    );
  }
}

export function runProductionBootstrap(input: {
  db: PrismaClient;
  now?: Date;
}): Promise<void> {
  if (bootstrapComplete) return Promise.resolve();
  if (bootstrapOperation) return bootstrapOperation;

  const operation = performProductionBootstrap(input);
  bootstrapOperation = operation;
  void operation.then(undefined, () => {
    if (!bootstrapComplete && bootstrapOperation === operation) {
      bootstrapOperation = undefined;
    }
  });
  return operation;
}
