import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AgencyRole,
  CallbackAttemptOutcome,
  CallbackStatus,
  ContactMethod,
  DataClassification,
  HandoffStatus,
  HandoffUrgency,
  LeadStatus,
  NoteConfidence,
  PrismaClient,
  StructuredNoteCategory,
} from "@/generated/prisma/client";
import {
  createCallback,
  createStructuredCrmNote,
  recordCallbackAttempt,
  resolveTransferTimeout,
  transitionCallback,
  transitionHandoffDisposition,
} from "@/lib/commands/operations-service";
import {
  classifyRecordForRetention,
  generateRetentionEligibilityPreview,
} from "@/lib/commands/retention-service";
import {
  recordProviderEvent,
  runAndPersistSimulations,
} from "@/lib/commands/simulation-service";
import { NotFoundError } from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { applyTestMigrations } from "@/lib/test/database";

let databasePath: string;
let prisma: PrismaClient;
let context: CommandContext;
let outsiderContext: CommandContext;
let leadId: string;
let ownerId: string;

beforeEach(async () => {
  databasePath = path.join(tmpdir(), `ficos-operations-${randomUUID()}.db`);
  await applyTestMigrations(databasePath);
  prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${databasePath}` }),
  });
  const owner = await prisma.user.create({
    data: { name: "Operations Owner", email: `${randomUUID()}@example.test` },
  });
  const outsider = await prisma.user.create({
    data: { name: "Outside Owner", email: `${randomUUID()}@example.test` },
  });
  const agency = await prisma.agency.create({
    data: {
      name: "Operations Agency",
      slug: `operations-${randomUUID()}`,
      memberships: {
        create: { userId: owner.id, role: AgencyRole.OWNER },
      },
    },
  });
  const otherAgency = await prisma.agency.create({
    data: {
      name: "Other Operations Agency",
      slug: `other-operations-${randomUUID()}`,
      memberships: {
        create: { userId: outsider.id, role: AgencyRole.OWNER },
      },
    },
  });
  const lead = await prisma.lead.create({
    data: {
      agencyId: agency.id,
      firstName: "Taylor",
      lastName: "Operations",
      source: "Integration test",
    },
  });
  ownerId = owner.id;
  leadId = lead.id;
  context = { agencyId: agency.id, userId: owner.id };
  outsiderContext = { agencyId: otherAgency.id, userId: outsider.id };
});

afterEach(async () => {
  await prisma.$disconnect();
  await unlink(databasePath).catch(() => undefined);
});

describe("callback, handoff, note, simulation, and retention integration", () => {
  it("records callback lifecycle and immutable attempts", async () => {
    const callback = await createCallback(prisma, context, {
      leadId,
      customerRequestedAt: new Date("2026-07-28T20:30:00.000Z"),
      timezone: "America/Chicago",
      reason: "Customer requested an afternoon callback.",
      assignedToUserId: ownerId,
      preferredCommunicationMethod: ContactMethod.PHONE,
      agencyZoomCommandReferences: [],
    });
    await transitionCallback(prisma, context, {
      callbackId: callback.id,
      toStatus: CallbackStatus.DUE_SOON,
      reason: "Callback entered the due-soon window.",
    });
    await transitionCallback(prisma, context, {
      callbackId: callback.id,
      toStatus: CallbackStatus.DUE,
      reason: "Callback became due.",
    });
    const attempt = await recordCallbackAttempt(prisma, context, {
      callbackId: callback.id,
      outcome: CallbackAttemptOutcome.REACHED,
      notes: "Customer reached in the local workflow.",
    });

    expect(attempt.attemptNumber).toBe(1);
    await expect(
      prisma.callbackAttempt.update({
        where: { id: attempt.id },
        data: { notes: "Attempted rewrite" },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.auditEvent.count({
        where: { leadId, eventType: "CALLBACK_ATTEMPT_RECORDED" },
      }),
    ).resolves.toBe(1);
  });

  it("recovers a failed handoff with a callback and local notification task", async () => {
    const handoff = await prisma.licensedAgentHandoff.create({
      data: {
        agencyId: context.agencyId,
        leadId,
        reason: "Licensed question requires transfer.",
        urgency: HandoffUrgency.URGENT,
        summary: "Customer asked a licensed coverage question.",
        completedIntake: {},
        missingInformation: [],
        customerPreferences: {},
        plannedAgencyZoomActions: [],
        status: HandoffStatus.NO_ANSWER,
        createdByUserId: ownerId,
      },
    });
    const updated = await transitionHandoffDisposition(prisma, context, {
      handoffId: handoff.id,
      toStatus: HandoffStatus.CALLBACK_REQUIRED,
      reason: "No representative answered within the configured timeout.",
      failureReason: "Simulated 15-second timeout.",
      retryEligible: true,
      callbackAt: new Date("2026-07-28T21:00:00.000Z"),
      callbackTimezone: "America/Chicago",
    });

    expect(updated.callbackId).not.toBeNull();
    await expect(
      prisma.task.count({ where: { leadId, type: "CALLBACK" } }),
    ).resolves.toBe(1);
    await expect(
      prisma.handoffDispositionEvent.count({
        where: { handoffId: handoff.id },
      }),
    ).resolves.toBe(1);
  });

  it("applies do-not-contact from an immutable structured note", async () => {
    const note = await createStructuredCrmNote(prisma, context, {
      leadId,
      category: StructuredNoteCategory.DO_NOT_CONTACT_REQUEST,
      structuredFields: { customerWordsRecorded: true },
      summary: "Customer requested removal from future outreach.",
      confidence: NoteConfidence.HIGH,
      customerConfirmed: true,
      agencyVisible: true,
      agencyZoomCommandMapping: {
        commandType: "MARK_DO_NOT_CONTACT",
      },
    });

    await expect(
      prisma.lead.findUniqueOrThrow({ where: { id: leadId } }),
    ).resolves.toMatchObject({ status: LeadStatus.DO_NOT_CONTACT });
    await expect(
      prisma.structuredCrmNote.update({
        where: { id: note.id },
        data: { summary: "Attempted rewrite" },
      }),
    ).rejects.toThrow();
  });

  it("persists all simulations and ignores duplicate provider events", async () => {
    const run = await runAndPersistSimulations(prisma, context, {
      label: "Integration regression",
      leadId,
    });
    const providerInput = {
      providerKind: "TELEPHONY" as const,
      externalEventId: "evt-1",
      eventType: "CALL_STATUS",
      retryClassification: "NEVER" as const,
      payload: { simulated: true },
      idempotencyKey: "provider-event-1",
      occurredAt: new Date("2026-07-27T18:00:00.000Z"),
    };
    const first = await recordProviderEvent(prisma, context, providerInput);
    const duplicate = await recordProviderEvent(prisma, context, providerInput);

    expect(run.sessions).toHaveLength(15);
    expect(first.duplicateIgnored).toBe(false);
    expect(duplicate.duplicateIgnored).toBe(true);
    expect(
      run.sessions.every(
        (session) =>
          !session.externalCallsMade &&
          !session.externalCrmWrites &&
          !session.aiModelContacted,
      ),
    ).toBe(true);
  });

  it("previews retention eligibility without deleting records", async () => {
    await prisma.retentionPolicy.create({
      data: {
        agencyId: context.agencyId,
        stableKey: "retention.test",
        version: 1,
        recordType: "Lead",
        classification: DataClassification.CUSTOMER_PERSONAL_INFORMATION,
        retentionDays: 1,
        description: "Test preview policy.",
      },
    });
    const metadata = await classifyRecordForRetention(prisma, context, {
      entityType: "Lead",
      entityId: leadId,
      classification: DataClassification.CUSTOMER_PERSONAL_INFORMATION,
      retentionPolicyKey: "retention.test",
      retentionStartDate: new Date("2026-07-01T00:00:00.000Z"),
    });
    const preview = await generateRetentionEligibilityPreview(
      prisma,
      context,
      new Date("2026-07-27T00:00:00.000Z"),
    );

    expect(preview.eligibleRecords).toEqual([
      expect.objectContaining({ entityId: leadId }),
    ]);
    await expect(
      prisma.retentionMetadata.findUniqueOrThrow({
        where: { id: metadata.id },
      }),
    ).resolves.toMatchObject({ deletionStatus: "NOT_ELIGIBLE" });
  });

  it("denies cross-agency operations as not found", async () => {
    await expect(
      createCallback(prisma, outsiderContext, {
        leadId,
        customerRequestedAt: new Date("2026-07-28T20:30:00.000Z"),
        timezone: "America/Chicago",
        reason: "Cross-agency callback attempt.",
        preferredCommunicationMethod: ContactMethod.PHONE,
        agencyZoomCommandReferences: [],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("resolves transfer timeout with agency over district over system priority", async () => {
    const district = await prisma.district.create({
      data: { key: `district-${randomUUID()}`, name: "Test District" },
    });
    await prisma.agency.update({
      where: { id: context.agencyId },
      data: { districtId: district.id },
    });
    await prisma.transferTimeoutConfiguration.createMany({
      data: [
        {
          scope: "SYSTEM",
          version: 1,
          timeoutSeconds: 15,
          description: "System.",
        },
        {
          scope: "DISTRICT",
          districtId: district.id,
          version: 1,
          timeoutSeconds: 18,
          description: "District.",
        },
        {
          scope: "AGENCY",
          agencyId: context.agencyId,
          version: 1,
          timeoutSeconds: 12,
          description: "Agency.",
        },
      ],
    });

    await expect(
      resolveTransferTimeout(prisma, context.agencyId),
    ).resolves.toMatchObject({ timeoutSeconds: 12, source: "AGENCY" });
  });
});
