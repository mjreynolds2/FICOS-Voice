import { randomUUID } from "node:crypto";
import { readFile, readdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AgencyRole,
  ConsentStatus,
  ContactMethod,
  LeadStatus,
  PrismaClient,
} from "@/generated/prisma/client";
import { AuthorizationError, DuplicateLeadError } from "@/lib/commands/errors";
import {
  assignLead,
  changeLeadStatus,
  createLead,
  recordConsent,
  updateLead,
  type CommandContext,
} from "@/lib/commands/lead-service";

let dbPath: string;
let prisma: PrismaClient;
let agencyId: string;
let otherAgencyId: string;
let ownerId: string;
let producerId: string;
let outsiderId: string;
let context: CommandContext;

async function applyMigrations(filePath: string) {
  const sqlite = new Database(filePath);
  const migrationsRoot = path.join(process.cwd(), "prisma", "migrations");
  const entries = (await readdir(migrationsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const migration of entries) {
    const sql = await readFile(
      path.join(migrationsRoot, migration, "migration.sql"),
      "utf8",
    );
    sqlite.exec(sql);
  }
  sqlite.close();
}

beforeEach(async () => {
  dbPath = path.join(tmpdir(), `ficos-commands-${randomUUID()}.db`);
  await applyMigrations(dbPath);
  prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${dbPath}` }),
  });

  const owner = await prisma.user.create({
    data: { name: "Test Owner", email: `owner-${randomUUID()}@example.test` },
  });
  const producer = await prisma.user.create({
    data: {
      name: "Test Producer",
      email: `producer-${randomUUID()}@example.test`,
    },
  });
  const outsider = await prisma.user.create({
    data: {
      name: "Other Agency Owner",
      email: `outsider-${randomUUID()}@example.test`,
    },
  });
  const agency = await prisma.agency.create({
    data: {
      name: "Test Texas Agency",
      slug: `test-texas-${randomUUID()}`,
      memberships: {
        create: [
          { userId: owner.id, role: AgencyRole.OWNER },
          { userId: producer.id, role: AgencyRole.MEMBER },
        ],
      },
    },
  });
  const otherAgency = await prisma.agency.create({
    data: {
      name: "Other Texas Agency",
      slug: `other-texas-${randomUUID()}`,
      memberships: {
        create: { userId: outsider.id, role: AgencyRole.OWNER },
      },
    },
  });

  agencyId = agency.id;
  otherAgencyId = otherAgency.id;
  ownerId = owner.id;
  producerId = producer.id;
  outsiderId = outsider.id;
  context = { agencyId, userId: ownerId };
});

afterEach(async () => {
  await prisma.$disconnect();
  await unlink(dbPath).catch(() => undefined);
});

describe("Texas lead command integration", () => {
  it("creates a lead with audit and timeline events and prevents a duplicate", async () => {
    const input = {
      firstName: "Jamie",
      lastName: "Torres",
      phone: "(214) 555-0199",
      email: "jamie.torres@example.test",
      source: "Texas website",
      texasCounty: "Dallas",
      assignedToId: producerId,
    };

    const lead = await createLead(prisma, context, input);

    expect(lead.agencyId).toBe(agencyId);
    expect(lead.status).toBe(LeadStatus.NEW);
    await expect(
      prisma.auditEvent.count({ where: { leadId: lead.id } }),
    ).resolves.toBe(1);
    await expect(
      prisma.timelineEvent.count({ where: { leadId: lead.id } }),
    ).resolves.toBe(1);

    await expect(createLead(prisma, context, input)).rejects.toBeInstanceOf(
      DuplicateLeadError,
    );
  });

  it("updates a lead and changes status with reconstructable history", async () => {
    const lead = await createLead(prisma, context, {
      firstName: "Taylor",
      lastName: "Scott",
      phone: "(512) 555-0101",
      texasCounty: "Travis",
    });

    const updated = await updateLead(prisma, context, {
      leadId: lead.id,
      expectedVersion: lead.version,
      firstName: "Taylor",
      lastName: "Scott",
      source: "Agent referral",
      texasCounty: "Williamson",
      notes: "Moved within Texas.",
    });
    await changeLeadStatus(prisma, context, {
      leadId: lead.id,
      status: LeadStatus.QUOTE_READY,
    });

    expect(updated.version).toBe(2);
    const audit = await prisma.auditEvent.findMany({
      where: { leadId: lead.id },
      orderBy: { occurredAt: "asc" },
    });
    const timeline = await prisma.timelineEvent.findMany({
      where: { leadId: lead.id },
      orderBy: { occurredAt: "asc" },
    });
    expect(audit.map((event) => event.eventType)).toEqual([
      "CREATED",
      "UPDATED",
      "STATUS_CHANGED",
    ]);
    expect(timeline.map((event) => event.eventType)).toEqual([
      "LEAD_CREATED",
      "LEAD_UPDATED",
      "STATUS_CHANGED",
    ]);
    expect(audit[1]?.metadata).toMatchObject({
      changedFields: ["notes", "source", "texasCounty", "version"],
      beforeFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      afterFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    const durableHistory = JSON.stringify(
      [...audit, ...timeline].map(({ summary, metadata }) => ({
        summary,
        metadata,
      })),
    );
    for (const rawCustomerValue of [
      "Taylor",
      "Scott",
      "(512) 555-0101",
      "5125550101",
      "Travis",
      "Williamson",
      "Moved within Texas.",
    ]) {
      expect(durableHistory).not.toContain(rawCustomerValue);
    }
  });

  it("appends granted and revoked consent without overwriting history", async () => {
    const lead = await createLead(prisma, context, {
      firstName: "Avery",
      lastName: "Lopez",
      phone: "(713) 555-0102",
    });

    await recordConsent(prisma, context, {
      leadId: lead.id,
      method: ContactMethod.PHONE,
      status: ConsentStatus.GRANTED,
      source: "Signed Texas web form",
    });
    await recordConsent(prisma, context, {
      leadId: lead.id,
      method: ContactMethod.PHONE,
      status: ConsentStatus.REVOKED,
      source: "Agent conversation",
      notes: "Lead withdrew phone permission.",
    });

    const records = await prisma.consentRecord.findMany({
      where: { leadId: lead.id },
      orderBy: { capturedAt: "asc" },
    });
    expect(records.map((record) => record.status)).toEqual([
      ConsentStatus.GRANTED,
      ConsentStatus.REVOKED,
    ]);
    const events = await prisma.timelineEvent.findMany({
      where: { leadId: lead.id },
      orderBy: { occurredAt: "asc" },
    });
    expect(events.map((event) => event.eventType)).toEqual([
      "LEAD_CREATED",
      "CONSENT_RECORDED",
      "CONSENT_REVOKED",
    ]);
    await expect(
      prisma.timelineEvent.delete({ where: { id: events[0]!.id } }),
    ).rejects.toThrow();
    await expect(
      prisma.timelineEvent.count({ where: { leadId: lead.id } }),
    ).resolves.toBe(3);
  });

  it("denies cross-agency reads and writes inside the command transaction", async () => {
    await expect(
      createLead(
        prisma,
        { agencyId, userId: outsiderId },
        {
          firstName: "Unauthorized",
          lastName: "Attempt",
          phone: "(469) 555-0103",
        },
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);

    await expect(
      createLead(
        prisma,
        { agencyId: otherAgencyId, userId: ownerId },
        {
          firstName: "Wrong",
          lastName: "Agency",
          phone: "(830) 555-0104",
        },
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("assigns only agency members and logs the assignment", async () => {
    const lead = await createLead(prisma, context, {
      firstName: "Jordan",
      lastName: "Davis",
      phone: "(817) 555-0105",
    });

    const assigned = await assignLead(prisma, context, {
      leadId: lead.id,
      assignedToId: producerId,
    });
    expect(assigned.assignedToId).toBe(producerId);
    await expect(
      assignLead(prisma, context, {
        leadId: lead.id,
        assignedToId: outsiderId,
      }),
    ).rejects.toBeInstanceOf(AuthorizationError);

    const audit = await prisma.auditEvent.findFirst({
      where: { leadId: lead.id, eventType: "ASSIGNED" },
    });
    const timeline = await prisma.timelineEvent.findFirst({
      where: { leadId: lead.id, eventType: "ASSIGNMENT_CHANGED" },
    });
    expect(audit).not.toBeNull();
    expect(timeline).not.toBeNull();
  });
});
