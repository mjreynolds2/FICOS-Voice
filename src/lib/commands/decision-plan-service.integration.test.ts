import { randomUUID } from "node:crypto";
import { readFile, readdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AgencyRole,
  AnswerState,
  ConsentStatus,
  ContactMethod,
  LeadProductType,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  generateAndSaveDecisionPlan,
  getAuthorizedDecisionPlan,
} from "@/lib/commands/decision-plan-service";
import { AuthorizationError, NotFoundError } from "@/lib/commands/errors";
import {
  createLead,
  recordConsent,
  updateLead,
  type CommandContext,
} from "@/lib/commands/lead-service";

let databasePath: string;
let prisma: PrismaClient;
let agencyId: string;
let otherAgencyId: string;
let ownerId: string;
let outsiderId: string;
let context: CommandContext;
let outsiderContext: CommandContext;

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
  databasePath = path.join(tmpdir(), `ficos-decision-${randomUUID()}.db`);
  await applyMigrations(databasePath);
  prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${databasePath}` }),
  });
  const owner = await prisma.user.create({
    data: { name: "Decision Owner", email: `${randomUUID()}@example.test` },
  });
  const outsider = await prisma.user.create({
    data: {
      name: "Other Agency Owner",
      email: `${randomUUID()}@example.test`,
    },
  });
  const agency = await prisma.agency.create({
    data: {
      name: "Decision Test Agency",
      slug: `decision-${randomUUID()}`,
      memberships: {
        create: { userId: owner.id, role: AgencyRole.OWNER },
      },
    },
  });
  const otherAgency = await prisma.agency.create({
    data: {
      name: "Other Decision Agency",
      slug: `other-decision-${randomUUID()}`,
      memberships: {
        create: { userId: outsider.id, role: AgencyRole.OWNER },
      },
    },
  });
  agencyId = agency.id;
  otherAgencyId = otherAgency.id;
  ownerId = owner.id;
  outsiderId = outsider.id;
  context = { agencyId, userId: ownerId };
  outsiderContext = { agencyId: otherAgencyId, userId: outsiderId };
});

afterEach(async () => {
  await prisma.$disconnect();
  await unlink(databasePath).catch(() => undefined);
});

async function createAutoLead(commandContext = context) {
  const lead = await createLead(prisma, commandContext, {
    firstName: "Jamie",
    lastName: `Torres-${randomUUID().slice(0, 6)}`,
    phone: `(214) 555-${Math.floor(1000 + Math.random() * 8999)}`,
    explicitProductType: LeadProductType.AUTO,
    source: "Texas auto web form",
  });
  await recordConsent(prisma, commandContext, {
    leadId: lead.id,
    method: ContactMethod.PHONE,
    status: ConsentStatus.GRANTED,
    source: "Texas auto web form",
  });
  await prisma.autoIntake.create({
    data: {
      leadId: lead.id,
      currentlyInsured: true,
      currentlyInsuredState: AnswerState.KNOWN,
      currentCarrier: "Fictional Carrier",
      currentCarrierState: AnswerState.KNOWN,
      policyExpirationState: AnswerState.KNOWN,
      desiredEffectiveDate: new Date("2026-08-15T00:00:00.000Z"),
      desiredEffectiveState: AnswerState.KNOWN,
      garagingAddressLine1: "100 Test Street",
      garagingAddressState: AnswerState.KNOWN,
      garagingCity: "Dallas",
      garagingCityState: AnswerState.KNOWN,
      garagingPostalCode: "75201",
      garagingPostalCodeState: AnswerState.KNOWN,
      drivers: {
        create: {
          firstName: "Jamie",
          lastName: "Torres",
          dateOfBirthState: AnswerState.KNOWN,
          licenseState: "TX",
          licenseStateState: AnswerState.KNOWN,
          licenseNumberState: AnswerState.KNOWN,
          isPrimary: true,
        },
      },
      vehicles: {
        create: {
          year: 2024,
          yearState: AnswerState.KNOWN,
          make: "Ford",
          makeState: AnswerState.KNOWN,
          model: "Explorer",
          modelState: AnswerState.KNOWN,
          vinState: AnswerState.KNOWN,
          ownership: "Financed",
        },
      },
    },
  });
  await prisma.agencyZoomLeadProfile.create({
    data: {
      leadId: lead.id,
      agencyZoomLeadId: `AZ-${randomUUID()}`,
      pipeline: "Texas Auto",
      stage: "Intake",
      rawExternalProductType: "Auto",
      lastSynchronizedAt: new Date("2026-07-26T18:00:00.000Z"),
      externalRecordVersion: "test-v1",
    },
  });
  return prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
}

describe("decision plan command integration", () => {
  it("persists a plan and produces audit and timeline events", async () => {
    const lead = await createAutoLead();
    const beforeAudit = await prisma.auditEvent.count({
      where: { leadId: lead.id },
    });
    const beforeTimeline = await prisma.timelineEvent.count({
      where: { leadId: lead.id },
    });

    const result = await generateAndSaveDecisionPlan(prisma, context, lead.id);

    expect(result.plan.planVersion).toBe(1);
    expect(result.plan.leadVersion).toBe(lead.version);
    expect(result.plan.plannedAgencyZoomCommands.length).toBeGreaterThan(0);
    await expect(
      prisma.auditEvent.count({ where: { leadId: lead.id } }),
    ).resolves.toBe(beforeAudit + 1);
    await expect(
      prisma.timelineEvent.count({ where: { leadId: lead.id } }),
    ).resolves.toBe(beforeTimeline + 1);
  });

  it("creates a new immutable version without overwriting the prior plan", async () => {
    const lead = await createAutoLead();
    const first = await generateAndSaveDecisionPlan(prisma, context, lead.id);
    const second = await generateAndSaveDecisionPlan(prisma, context, lead.id);

    expect(second.plan.planVersion).toBe(2);
    expect(second.plan.previousPlanId).toBe(first.plan.id);
    await expect(
      prisma.decisionPlan.count({ where: { leadId: lead.id } }),
    ).resolves.toBe(2);
    await expect(
      prisma.decisionPlan.update({
        where: { id: first.plan.id },
        data: { readinessScore: 0 },
      }),
    ).rejects.toThrow();
    const supersededEvents = await prisma.timelineEvent.count({
      where: {
        leadId: lead.id,
        eventType: "DECISION_PLAN_SUPERSEDED",
      },
    });
    expect(supersededEvents).toBe(1);
  });

  it("identifies a plan as stale after the lead version changes", async () => {
    const lead = await createAutoLead();
    const generated = await generateAndSaveDecisionPlan(
      prisma,
      context,
      lead.id,
    );
    const updated = await updateLead(prisma, context, {
      leadId: lead.id,
      expectedVersion: lead.version,
      firstName: lead.firstName,
      lastName: lead.lastName,
      source: "Updated Texas source",
      explicitProductType: LeadProductType.AUTO,
    });
    expect(generated.plan.leadVersion).not.toBe(updated.version);
  });

  it("denies cross-agency plan generation", async () => {
    const otherLead = await createAutoLead(outsiderContext);
    await expect(
      generateAndSaveDecisionPlan(prisma, context, otherLead.id),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("denies cross-agency plan viewing and invalid membership", async () => {
    const otherLead = await createAutoLead(outsiderContext);
    const generated = await generateAndSaveDecisionPlan(
      prisma,
      outsiderContext,
      otherLead.id,
    );
    await expect(
      getAuthorizedDecisionPlan(prisma, context, generated.plan.id),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      getAuthorizedDecisionPlan(
        prisma,
        { agencyId: otherAgencyId, userId: ownerId },
        generated.plan.id,
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);
  });
});
