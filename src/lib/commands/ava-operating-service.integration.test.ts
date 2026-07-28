import { randomUUID } from "node:crypto";
import { readFile, readdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AgencyRole,
  ApprovalDecisionType,
  ApprovalRequestStatus,
  ApprovalRequestType,
  ConsentStatus,
  ContactMethod,
  ConversationMemoryCategory,
  ConversationState,
  ExecutionQueueStatus,
  HandoffUrgency,
  LeadProductType,
  OperatingPolicyStatus,
  PrismaClient,
  QueueOperatorAction,
} from "@/generated/prisma/client";
import {
  appendConversationMemory,
  createConversationWorkflow,
  createLicensedAgentHandoff,
  decideApproval,
  requestApproval,
  transitionConversation,
  transitionExecutionQueue,
} from "@/lib/commands/ava-operating-service";
import { generateAndSaveDecisionPlan } from "@/lib/commands/decision-plan-service";
import { operateQueueItem } from "@/lib/commands/queue-service";
import {
  AuthorizationError,
  InvalidApprovalDecisionError,
  InvalidTransitionError,
  NotFoundError,
} from "@/lib/commands/errors";
import {
  createLead,
  recordConsent,
  type CommandContext,
} from "@/lib/commands/lead-service";

let databasePath: string;
let prisma: PrismaClient;
let context: CommandContext;
let outsiderContext: CommandContext;
let ownerId: string;
let outsiderId: string;
let leadId: string;
let planId: string;
let commandId: string;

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
  databasePath = path.join(tmpdir(), `ficos-ava-${randomUUID()}.db`);
  await applyMigrations(databasePath);
  prisma = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url: `file:${databasePath}` }),
  });
  const owner = await prisma.user.create({
    data: { name: "Ava Owner", email: `${randomUUID()}@example.test` },
  });
  const outsider = await prisma.user.create({
    data: { name: "Outside Owner", email: `${randomUUID()}@example.test` },
  });
  const agency = await prisma.agency.create({
    data: {
      name: "Ava Framework Agency",
      slug: `ava-${randomUUID()}`,
      memberships: {
        create: { userId: owner.id, role: AgencyRole.OWNER },
      },
    },
  });
  const otherAgency = await prisma.agency.create({
    data: {
      name: "Other Ava Agency",
      slug: `other-ava-${randomUUID()}`,
      memberships: {
        create: { userId: outsider.id, role: AgencyRole.OWNER },
      },
    },
  });
  ownerId = owner.id;
  outsiderId = outsider.id;
  context = { agencyId: agency.id, userId: owner.id };
  outsiderContext = { agencyId: otherAgency.id, userId: outsider.id };

  await prisma.conversationTransitionRule.createMany({
    data: [
      {
        agencyId: agency.id,
        stableKey: "conversation.new.awaiting_contact",
        version: 1,
        fromState: ConversationState.NEW,
        toState: ConversationState.AWAITING_CONTACT,
        enabled: true,
        description: "Technical test path.",
        configuration: { technicalLifecycleOnly: true },
        status: OperatingPolicyStatus.ACTIVE,
      },
      {
        agencyId: agency.id,
        stableKey: "conversation.awaiting_contact.greeting",
        version: 1,
        fromState: ConversationState.AWAITING_CONTACT,
        toState: ConversationState.GREETING,
        enabled: true,
        description: "Technical test path.",
        configuration: { technicalLifecycleOnly: true },
        status: OperatingPolicyStatus.ACTIVE,
      },
    ],
  });
  const lead = await createLead(prisma, context, {
    firstName: "Avery",
    lastName: `Test-${randomUUID().slice(0, 6)}`,
    phone: "(214) 555-0110",
    explicitProductType: LeadProductType.AUTO,
    source: "Texas integration test",
  });
  leadId = lead.id;
  await recordConsent(prisma, context, {
    leadId,
    method: ContactMethod.PHONE,
    status: ConsentStatus.GRANTED,
    source: "Texas integration test",
  });
  const generated = await generateAndSaveDecisionPlan(prisma, context, leadId);
  planId = generated.plan.id;
  const plannedCommand = generated.plan.plannedAgencyZoomCommands[0];
  if (!plannedCommand) throw new Error("Expected a planned command.");
  commandId = plannedCommand.id;
});

afterEach(async () => {
  await prisma.$disconnect();
  await unlink(databasePath).catch(() => undefined);
});

describe("Ava operating service integration", () => {
  it("records legal state transitions with immutable audit and timeline history", async () => {
    const workflow = await createConversationWorkflow(prisma, context, {
      leadId,
      decisionPlanId: planId,
    });
    const updated = await transitionConversation(prisma, context, {
      workflowId: workflow.id,
      expectedVersion: workflow.version,
      toState: ConversationState.AWAITING_CONTACT,
      reason: "Human recorded that preparation is complete.",
    });

    expect(updated.currentState).toBe(ConversationState.AWAITING_CONTACT);
    expect(updated.version).toBe(2);
    expect(updated.transitions).toHaveLength(1);
    await expect(
      prisma.auditEvent.count({
        where: { leadId, eventType: "CONVERSATION_STATE_TRANSITIONED" },
      }),
    ).resolves.toBe(1);
    await expect(
      prisma.timelineEvent.count({
        where: { leadId, eventType: "CONVERSATION_STATE_TRANSITIONED" },
      }),
    ).resolves.toBe(1);
    await expect(
      prisma.conversationStateTransition.update({
        where: { id: updated.transitions[0]!.id },
        data: { reason: "Attempted rewrite" },
      }),
    ).rejects.toThrow();
  });

  it("prevents an unregistered or skipped conversation transition", async () => {
    const workflow = await createConversationWorkflow(prisma, context, {
      leadId,
    });

    await expect(
      transitionConversation(prisma, context, {
        workflowId: workflow.id,
        expectedVersion: workflow.version,
        toState: ConversationState.COMPLETED,
        reason: "Attempt to skip lifecycle states.",
      }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it("denies cross-agency workflow creation and access", async () => {
    await expect(
      createConversationWorkflow(prisma, outsiderContext, {
        leadId,
        decisionPlanId: planId,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("records call-plan approval requests and human decisions", async () => {
    const requested = await requestApproval(prisma, context, {
      leadId,
      type: ApprovalRequestType.CALL_PLAN,
      decisionPlanId: planId,
      reason: "Licensed review is requested.",
    });
    const decided = await decideApproval(prisma, context, {
      approvalRequestId: requested.approval.id,
      decisionType: ApprovalDecisionType.APPROVE,
      reason: "Plan was reviewed by the agency owner.",
    });

    expect(decided.approval.status).toBe(ApprovalRequestStatus.APPROVED);
    await expect(
      prisma.approvalDecision.count({
        where: { approvalRequestId: requested.approval.id },
      }),
    ).resolves.toBe(1);
    await expect(
      prisma.auditEvent.count({
        where: { leadId, eventType: "APPROVAL_DECIDED" },
      }),
    ).resolves.toBe(1);
  });

  it("requires explicit override approval for human overrides", async () => {
    const workflow = await createConversationWorkflow(prisma, context, {
      leadId,
    });
    const requested = await requestApproval(prisma, context, {
      leadId,
      type: ApprovalRequestType.HUMAN_OVERRIDE,
      workflowId: workflow.id,
      reason: "A human override is proposed.",
    });

    await expect(
      decideApproval(prisma, context, {
        approvalRequestId: requested.approval.id,
        decisionType: ApprovalDecisionType.APPROVE,
        reason: "Generic approval is intentionally insufficient.",
      }),
    ).rejects.toBeInstanceOf(InvalidApprovalDecisionError);
    const approved = await decideApproval(prisma, context, {
      approvalRequestId: requested.approval.id,
      decisionType: ApprovalDecisionType.APPROVE_OVERRIDE,
      reason: "The agency owner explicitly approved the override.",
    });
    expect(approved.approval.status).toBe(ApprovalRequestStatus.APPROVED);
  });

  it("creates a local-only AgencyZoom queue item and stops at approval", async () => {
    const requested = await requestApproval(prisma, context, {
      leadId,
      type: ApprovalRequestType.AGENCY_ZOOM_COMMAND_EXECUTION,
      decisionPlanId: planId,
      plannedAgencyZoomCommandId: commandId,
      reason: "Request human review of this planned CRM command.",
    });

    expect(requested.queueItem?.status).toBe(ExecutionQueueStatus.QUEUED);
    expect(requested.queueItem?.payload).toMatchObject({
      externalRequestSent: false,
    });
    const approved = await decideApproval(prisma, context, {
      approvalRequestId: requested.approval.id,
      decisionType: ApprovalDecisionType.APPROVE,
      reason: "Command is approved for a future executor.",
    });
    const queue = await prisma.agencyZoomExecutionQueueItem.findUniqueOrThrow({
      where: { approvalRequestId: approved.approval.id },
    });
    expect(queue.status).toBe(ExecutionQueueStatus.APPROVED);
    expect(queue.attemptCount).toBe(0);
    expect(queue.executionStartedAt).toBeNull();
    expect(queue.completedAt).toBeNull();
  });

  it("supports rejection followed by a new audited resubmission", async () => {
    const requested = await requestApproval(prisma, context, {
      leadId,
      type: ApprovalRequestType.CALL_PLAN,
      decisionPlanId: planId,
      reason: "Initial review request.",
    });
    await decideApproval(prisma, context, {
      approvalRequestId: requested.approval.id,
      decisionType: ApprovalDecisionType.REJECT,
      reason: "More context is needed.",
    });
    const resubmitted = await decideApproval(prisma, context, {
      approvalRequestId: requested.approval.id,
      decisionType: ApprovalDecisionType.RESUBMIT,
      reason: "Context was added and a new review is requested.",
    });

    expect(resubmitted.approval.status).toBe(ApprovalRequestStatus.PENDING);
    expect(resubmitted.approval.resubmittedFromId).toBe(requested.approval.id);
    await expect(
      prisma.approvalRequest.findUniqueOrThrow({
        where: { id: requested.approval.id },
      }),
    ).resolves.toMatchObject({
      status: ApprovalRequestStatus.SUPERSEDED,
    });
  });

  it("models local failure and retry states without an external request", async () => {
    const requested = await requestApproval(prisma, context, {
      leadId,
      type: ApprovalRequestType.AGENCY_ZOOM_COMMAND_EXECUTION,
      decisionPlanId: planId,
      plannedAgencyZoomCommandId: commandId,
      reason: "Queue lifecycle test.",
    });
    await decideApproval(prisma, context, {
      approvalRequestId: requested.approval.id,
      decisionType: ApprovalDecisionType.APPROVE,
      reason: "Approved for local lifecycle verification.",
    });
    const queueId = requested.queueItem!.id;
    await transitionExecutionQueue(prisma, context, {
      queueItemId: queueId,
      toStatus: ExecutionQueueStatus.EXECUTING,
      reason: "Local executor state entered by the test.",
    });
    await transitionExecutionQueue(prisma, context, {
      queueItemId: queueId,
      toStatus: ExecutionQueueStatus.FAILED,
      reason: "Local failure recorded.",
      errorMessage: "Fictional local failure; no network request occurred.",
    });
    const retry = await transitionExecutionQueue(prisma, context, {
      queueItemId: queueId,
      toStatus: ExecutionQueueStatus.RETRY_PENDING,
      reason: "Human scheduled a local retry.",
      nextAttemptAt: new Date("2026-08-01T15:00:00.000Z"),
    });

    expect(retry.status).toBe(ExecutionQueueStatus.RETRY_PENDING);
    expect(retry.attemptCount).toBe(1);
    const latestAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { entityId: queueId, eventType: "EXECUTION_QUEUE_UPDATED" },
      orderBy: { occurredAt: "desc" },
    });
    expect(latestAudit.metadata).toMatchObject({
      externalRequestSent: false,
      externalNetworkRequestSent: false,
    });
  });

  it("records queue hold controls and blocks requester self-approval", async () => {
    const requested = await requestApproval(prisma, context, {
      leadId,
      type: ApprovalRequestType.AGENCY_ZOOM_COMMAND_EXECUTION,
      decisionPlanId: planId,
      plannedAgencyZoomCommandId: commandId,
      reason: "Queue operator control test.",
    });
    const held = await operateQueueItem(prisma, context, {
      queueItemId: requested.queueItem!.id,
      action: QueueOperatorAction.PLACE_ON_HOLD,
      reason: "Operator placed the local payload on hold.",
    });
    expect(held.status).toBe(ExecutionQueueStatus.ON_HOLD);
    const released = await operateQueueItem(prisma, context, {
      queueItemId: requested.queueItem!.id,
      action: QueueOperatorAction.RELEASE_HOLD,
      reason: "Operator released the local payload.",
    });
    expect(released.status).toBe(ExecutionQueueStatus.QUEUED);
    await prisma.approvalRequest.update({
      where: { id: requested.approval.id },
      data: { status: ApprovalRequestStatus.APPROVED },
    });
    await expect(
      operateQueueItem(prisma, context, {
        queueItemId: requested.queueItem!.id,
        action: QueueOperatorAction.APPROVE,
        reason: "Requester attempts to approve their own command.",
      }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      prisma.queueOperatorEvent.count({
        where: { queueItemId: requested.queueItem!.id },
      }),
    ).resolves.toBe(2);
  });

  it("creates a structured handoff and validates agency membership", async () => {
    await expect(
      createLicensedAgentHandoff(prisma, context, {
        leadId,
        decisionPlanId: planId,
        reason: "Licensed review is required.",
        urgency: HandoffUrgency.PRIORITY,
        summary: "Review the plan and unresolved intake.",
        assignedToUserId: outsiderId,
      }),
    ).rejects.toThrow();
    const handoff = await createLicensedAgentHandoff(prisma, context, {
      leadId,
      decisionPlanId: planId,
      reason: "Licensed review is required.",
      urgency: HandoffUrgency.PRIORITY,
      summary: "Review the plan and unresolved intake.",
      assignedToUserId: ownerId,
    });

    expect(handoff.assignedToUserId).toBe(ownerId);
    expect(handoff.plannedAgencyZoomActions).toBeInstanceOf(Array);
    await expect(
      prisma.timelineEvent.count({
        where: { leadId, eventType: "HANDOFF_CREATED" },
      }),
    ).resolves.toBe(1);
  });

  it("appends persistent memory and prevents rewriting it", async () => {
    const memory = await appendConversationMemory(prisma, context, {
      leadId,
      category: ConversationMemoryCategory.COMMUNICATION_PREFERENCE,
      summary: "Prefers an afternoon callback.",
      details: "Recorded from the existing lead note.",
      source: "Human review",
    });

    expect(memory.summary).toBe("Prefers an afternoon callback.");
    await expect(
      prisma.conversationMemoryEntry.update({
        where: { id: memory.id },
        data: { summary: "Attempted rewrite" },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.auditEvent.count({
        where: { leadId, eventType: "CONVERSATION_MEMORY_RECORDED" },
      }),
    ).resolves.toBe(1);
  });
});
