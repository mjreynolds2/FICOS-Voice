import {
  ActorType,
  ApprovalDecisionType,
  ApprovalRequestStatus,
  ApprovalRequestType,
  AuditEventType,
  ConversationState,
  ConversationWorkflowStatus,
  ExecutionQueueStatus,
  PlannedCommandLifecycle,
  Prisma,
  type PrismaClient,
  TimelineEventType,
} from "@/generated/prisma/client";
import {
  requireConversationTransition,
  requireExecutionQueueTransition,
} from "@/lib/ava/state-machine";
import {
  appendConversationMemorySchema,
  createConversationWorkflowSchema,
  createHandoffSchema,
  decideApprovalSchema,
  requestApprovalSchema,
  transitionConversationSchema,
  transitionExecutionQueueSchema,
  type AppendConversationMemoryInput,
  type CreateConversationWorkflowInput,
  type CreateHandoffInput,
  type DecideApprovalInput,
  type RequestApprovalInput,
  type TransitionConversationInput,
  type TransitionExecutionQueueInput,
} from "@/lib/commands/ava-schemas";
import {
  AuthorizationError,
  ConflictError,
  InvalidApprovalDecisionError,
  NotFoundError,
} from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { createCorrelationIds } from "@/lib/observability/correlation";
import {
  sanitizePersistenceValue,
  serializePersistenceSafeFailure,
} from "@/lib/privacy/persistence-sanitizer";

type Transaction = Prisma.TransactionClient;

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function assertMembership(tx: Transaction, context: CommandContext) {
  const membership = await tx.agencyMembership.findUnique({
    where: {
      userId_agencyId: {
        userId: context.userId,
        agencyId: context.agencyId,
      },
    },
    select: { id: true },
  });
  if (!membership) throw new AuthorizationError();
}

async function requireLead(
  tx: Transaction,
  context: CommandContext,
  leadId: string,
) {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, agencyId: context.agencyId },
    include: {
      autoIntake: { select: { completionState: true } },
      homeIntake: { select: { completionState: true } },
    },
  });
  if (!lead) throw new NotFoundError("Lead not found for this agency.");
  return lead;
}

async function requireAgencyMember(
  tx: Transaction,
  agencyId: string,
  userId: string,
) {
  const membership = await tx.agencyMembership.findUnique({
    where: { userId_agencyId: { userId, agencyId } },
    select: { id: true },
  });
  if (!membership) {
    throw new AuthorizationError(
      "The selected user is not a member of this agency.",
    );
  }
}

async function recordOperatingEvent(
  tx: Transaction,
  context: CommandContext,
  input: {
    leadId: string;
    auditType: AuditEventType;
    timelineType: TimelineEventType;
    entityType: string;
    entityId: string;
    summary: string;
    metadata?: unknown;
  },
) {
  const occurredAt = new Date();
  const metadata = json(
    sanitizePersistenceValue(
      {
        ...(input.metadata && typeof input.metadata === "object"
          ? input.metadata
          : {}),
        externalNetworkRequestSent: false,
        automaticExecutionPerformed: false,
      },
      { context: "audit" },
    ),
  );
  const correlation = createCorrelationIds(context);
  await Promise.all([
    tx.auditEvent.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        actorUserId: context.userId,
        actorType: ActorType.HUMAN,
        eventType: input.auditType,
        entityType: input.entityType,
        entityId: input.entityId,
        summary: input.summary,
        ...correlation,
        metadata,
        occurredAt,
      },
    }),
    tx.timelineEvent.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        actorUserId: context.userId,
        actorType: ActorType.HUMAN,
        eventType: input.timelineType,
        summary: input.summary,
        metadata,
        occurredAt,
      },
    }),
  ]);
}

export async function createConversationWorkflow(
  db: PrismaClient,
  context: CommandContext,
  rawInput: CreateConversationWorkflowInput,
) {
  const input = createConversationWorkflowSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    await requireLead(tx, context, input.leadId);
    if (input.decisionPlanId) {
      const plan = await tx.decisionPlan.findFirst({
        where: {
          id: input.decisionPlanId,
          leadId: input.leadId,
          agencyId: context.agencyId,
        },
        select: { id: true },
      });
      if (!plan) throw new NotFoundError("Decision plan not found.");
    }
    const open = await tx.conversationWorkflow.findFirst({
      where: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        status: ConversationWorkflowStatus.OPEN,
      },
      select: { id: true },
    });
    if (open) {
      throw new ConflictError("An open conversation workflow already exists.");
    }
    const workflow = await tx.conversationWorkflow.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        decisionPlanId: input.decisionPlanId,
        currentState: ConversationState.NEW,
        createdByUserId: context.userId,
      },
    });
    await recordOperatingEvent(tx, context, {
      leadId: input.leadId,
      auditType: AuditEventType.CONVERSATION_WORKFLOW_CREATED,
      timelineType: TimelineEventType.CONVERSATION_WORKFLOW_CREATED,
      entityType: "ConversationWorkflow",
      entityId: workflow.id,
      summary: "Local Ava conversation workflow created in New state.",
      metadata: { decisionPlanId: input.decisionPlanId ?? null },
    });
    return workflow;
  });
}

export async function transitionConversation(
  db: PrismaClient,
  context: CommandContext,
  rawInput: TransitionConversationInput,
) {
  const input = transitionConversationSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    const workflow = await tx.conversationWorkflow.findFirst({
      where: {
        id: input.workflowId,
        agencyId: context.agencyId,
        lead: { agencyId: context.agencyId },
      },
    });
    if (!workflow) throw new NotFoundError("Conversation workflow not found.");
    if (workflow.version !== input.expectedVersion) {
      throw new ConflictError("The conversation workflow has changed.");
    }
    if (workflow.status !== ConversationWorkflowStatus.OPEN) {
      throw new ConflictError("The conversation workflow is not open.");
    }
    const rules = await tx.conversationTransitionRule.findMany({
      where: {
        agencyId: context.agencyId,
        fromState: workflow.currentState,
      },
    });
    const transitionRule = requireConversationTransition(
      workflow.currentState,
      input.toState,
      rules,
    );
    const terminalStatus =
      input.toState === ConversationState.COMPLETED
        ? ConversationWorkflowStatus.COMPLETED
        : input.toState === ConversationState.CLOSED ||
            input.toState === ConversationState.DO_NOT_CONTACT
          ? ConversationWorkflowStatus.CLOSED
          : ConversationWorkflowStatus.OPEN;
    const occurredAt = new Date();
    const update = await tx.conversationWorkflow.updateMany({
      where: {
        id: workflow.id,
        agencyId: context.agencyId,
        version: input.expectedVersion,
      },
      data: {
        currentState: input.toState,
        status: terminalStatus,
        version: { increment: 1 },
        completedAt:
          input.toState === ConversationState.COMPLETED ? occurredAt : null,
        closedAt:
          input.toState === ConversationState.CLOSED ||
          input.toState === ConversationState.DO_NOT_CONTACT
            ? occurredAt
            : null,
      },
    });
    if (update.count !== 1) {
      throw new ConflictError("The conversation workflow has changed.");
    }
    const transition = await tx.conversationStateTransition.create({
      data: {
        agencyId: context.agencyId,
        leadId: workflow.leadId,
        workflowId: workflow.id,
        fromState: workflow.currentState,
        toState: input.toState,
        ruleKey: transitionRule.stableKey,
        ruleVersion: transitionRule.version,
        reason: input.reason,
        actorUserId: context.userId,
        occurredAt,
        metadata: json({ policyContentApplied: false }),
      },
    });
    await recordOperatingEvent(tx, context, {
      leadId: workflow.leadId,
      auditType: AuditEventType.CONVERSATION_STATE_TRANSITIONED,
      timelineType: TimelineEventType.CONVERSATION_STATE_TRANSITIONED,
      entityType: "ConversationStateTransition",
      entityId: transition.id,
      summary: `Conversation workflow moved from ${workflow.currentState} to ${input.toState}.`,
      metadata: {
        workflowId: workflow.id,
        fromState: workflow.currentState,
        toState: input.toState,
        ruleKey: transitionRule.stableKey,
        ruleVersion: transitionRule.version,
        reason: input.reason,
      },
    });
    return tx.conversationWorkflow.findUniqueOrThrow({
      where: { id: workflow.id },
      include: { transitions: { orderBy: { occurredAt: "asc" } } },
    });
  });
}

async function resolveApprovalTarget(
  tx: Transaction,
  context: CommandContext,
  input: ReturnType<typeof requestApprovalSchema.parse>,
) {
  await requireLead(tx, context, input.leadId);
  let decisionPlanId = input.decisionPlanId;
  let command: Awaited<
    ReturnType<typeof tx.plannedAgencyZoomCommand.findFirst>
  > | null = null;
  if (input.plannedAgencyZoomCommandId) {
    command = await tx.plannedAgencyZoomCommand.findFirst({
      where: {
        id: input.plannedAgencyZoomCommandId,
        decisionPlan: {
          agencyId: context.agencyId,
          leadId: input.leadId,
        },
      },
    });
    if (!command) throw new NotFoundError("Planned command not found.");
    const plan = await tx.decisionPlan.findUniqueOrThrow({
      where: { id: command.decisionPlanId },
      select: { id: true },
    });
    decisionPlanId = plan.id;
  }
  if (decisionPlanId) {
    const plan = await tx.decisionPlan.findFirst({
      where: {
        id: decisionPlanId,
        agencyId: context.agencyId,
        leadId: input.leadId,
      },
      select: { id: true },
    });
    if (!plan) throw new NotFoundError("Decision plan not found.");
  }
  if (input.workflowId) {
    const workflow = await tx.conversationWorkflow.findFirst({
      where: {
        id: input.workflowId,
        agencyId: context.agencyId,
        leadId: input.leadId,
      },
      select: { id: true },
    });
    if (!workflow) throw new NotFoundError("Conversation workflow not found.");
  }
  return { decisionPlanId, command };
}

async function createQueueItem(
  tx: Transaction,
  context: CommandContext,
  approvalRequestId: string,
  leadId: string,
  command: NonNullable<
    Awaited<ReturnType<typeof tx.plannedAgencyZoomCommand.findFirst>>
  >,
) {
  return tx.agencyZoomExecutionQueueItem.create({
    data: {
      agencyId: context.agencyId,
      leadId,
      plannedCommandId: command.id,
      approvalRequestId,
      status: ExecutionQueueStatus.QUEUED,
      payload: json({
        commandType: command.commandType,
        currentKnownValues: command.currentKnownValues,
        missingRequiredValues: command.missingRequiredValues,
        externalRequestSent: false,
      }),
      idempotencyKey: `${command.idempotencyBasis}:approval:${approvalRequestId}`,
    },
  });
}

export async function requestApproval(
  db: PrismaClient,
  context: CommandContext,
  rawInput: RequestApprovalInput,
) {
  const input = requestApprovalSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    const target = await resolveApprovalTarget(tx, context, input);
    const duplicate = await tx.approvalRequest.findFirst({
      where: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        status: ApprovalRequestStatus.PENDING,
        type: input.type,
        decisionPlanId: target.decisionPlanId,
        plannedAgencyZoomCommandId: input.plannedAgencyZoomCommandId,
        workflowId: input.workflowId,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictError(
        "A matching approval request is already pending.",
      );
    }
    const approval = await tx.approvalRequest.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        decisionPlanId: target.decisionPlanId,
        plannedAgencyZoomCommandId: input.plannedAgencyZoomCommandId,
        workflowId: input.workflowId,
        type: input.type,
        reason: input.reason,
        requestedByUserId: context.userId,
      },
    });
    const queueItem = target.command
      ? await createQueueItem(
          tx,
          context,
          approval.id,
          input.leadId,
          target.command,
        )
      : null;
    await recordOperatingEvent(tx, context, {
      leadId: input.leadId,
      auditType: AuditEventType.APPROVAL_REQUESTED,
      timelineType: TimelineEventType.APPROVAL_REQUESTED,
      entityType: "ApprovalRequest",
      entityId: approval.id,
      summary: `${input.type} approval requested.`,
      metadata: {
        decisionPlanId: target.decisionPlanId ?? null,
        plannedAgencyZoomCommandId: input.plannedAgencyZoomCommandId ?? null,
        workflowId: input.workflowId ?? null,
        queueItemId: queueItem?.id ?? null,
      },
    });
    return { approval, queueItem };
  });
}

function resultingApprovalStatus(decision: ApprovalDecisionType) {
  switch (decision) {
    case ApprovalDecisionType.APPROVE:
    case ApprovalDecisionType.APPROVE_OVERRIDE:
      return ApprovalRequestStatus.APPROVED;
    case ApprovalDecisionType.REJECT:
      return ApprovalRequestStatus.REJECTED;
    case ApprovalDecisionType.CANCEL:
      return ApprovalRequestStatus.CANCELLED;
    default:
      return ApprovalRequestStatus.SUPERSEDED;
  }
}

export async function decideApproval(
  db: PrismaClient,
  context: CommandContext,
  rawInput: DecideApprovalInput,
) {
  const input = decideApprovalSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    const approval = await tx.approvalRequest.findFirst({
      where: {
        id: input.approvalRequestId,
        agencyId: context.agencyId,
        lead: { agencyId: context.agencyId },
      },
      include: {
        executionQueueItem: true,
        plannedAgencyZoomCommand: true,
      },
    });
    if (!approval) throw new NotFoundError("Approval request not found.");

    if (input.decisionType === ApprovalDecisionType.RESUBMIT) {
      if (
        approval.status !== ApprovalRequestStatus.REJECTED &&
        approval.status !== ApprovalRequestStatus.CANCELLED
      ) {
        throw new InvalidApprovalDecisionError(
          "Only rejected or cancelled requests can be resubmitted.",
        );
      }
      await tx.approvalRequest.update({
        where: { id: approval.id },
        data: {
          status: ApprovalRequestStatus.SUPERSEDED,
          decidedAt: new Date(),
        },
      });
      const resubmission = await tx.approvalRequest.create({
        data: {
          agencyId: approval.agencyId,
          leadId: approval.leadId,
          decisionPlanId: approval.decisionPlanId,
          plannedAgencyZoomCommandId: approval.plannedAgencyZoomCommandId,
          workflowId: approval.workflowId,
          type: approval.type,
          reason: input.reason,
          requestedByUserId: context.userId,
          resubmittedFromId: approval.id,
        },
      });
      if (approval.plannedAgencyZoomCommand) {
        await createQueueItem(
          tx,
          context,
          resubmission.id,
          approval.leadId,
          approval.plannedAgencyZoomCommand,
        );
      }
      const decision = await tx.approvalDecision.create({
        data: {
          agencyId: context.agencyId,
          leadId: approval.leadId,
          approvalRequestId: approval.id,
          decisionType: input.decisionType,
          previousStatus: approval.status,
          resultingStatus: ApprovalRequestStatus.SUPERSEDED,
          reason: input.reason,
          decidedByUserId: context.userId,
        },
      });
      await recordOperatingEvent(tx, context, {
        leadId: approval.leadId,
        auditType: AuditEventType.APPROVAL_DECIDED,
        timelineType: TimelineEventType.APPROVAL_DECIDED,
        entityType: "ApprovalDecision",
        entityId: decision.id,
        summary: `${approval.type} approval resubmitted as a new pending request.`,
        metadata: {
          approvalRequestId: approval.id,
          resubmissionId: resubmission.id,
          decisionType: input.decisionType,
        },
      });
      return { approval: resubmission, decision };
    }

    if (approval.status !== ApprovalRequestStatus.PENDING) {
      throw new InvalidApprovalDecisionError(
        "Only pending requests can be approved, rejected, or cancelled.",
      );
    }
    if (
      input.decisionType === ApprovalDecisionType.APPROVE_OVERRIDE &&
      approval.type !== ApprovalRequestType.HUMAN_OVERRIDE
    ) {
      throw new InvalidApprovalDecisionError(
        "Override approval is only valid for a human override request.",
      );
    }
    if (
      input.decisionType === ApprovalDecisionType.APPROVE &&
      approval.type === ApprovalRequestType.HUMAN_OVERRIDE
    ) {
      throw new InvalidApprovalDecisionError(
        "Human overrides require the explicit override approval decision.",
      );
    }
    const resultingStatus = resultingApprovalStatus(input.decisionType);
    const decidedAt = new Date();
    await tx.approvalRequest.update({
      where: { id: approval.id },
      data: { status: resultingStatus, decidedAt },
    });
    const decision = await tx.approvalDecision.create({
      data: {
        agencyId: context.agencyId,
        leadId: approval.leadId,
        approvalRequestId: approval.id,
        decisionType: input.decisionType,
        previousStatus: approval.status,
        resultingStatus,
        reason: input.reason,
        decidedByUserId: context.userId,
      },
    });
    if (approval.executionQueueItem) {
      const targetQueueStatus =
        resultingStatus === ApprovalRequestStatus.APPROVED
          ? ExecutionQueueStatus.APPROVED
          : ExecutionQueueStatus.CANCELLED;
      requireExecutionQueueTransition(
        approval.executionQueueItem.status,
        targetQueueStatus,
      );
      await tx.agencyZoomExecutionQueueItem.update({
        where: { id: approval.executionQueueItem.id },
        data: {
          status: targetQueueStatus,
          approvedAt:
            targetQueueStatus === ExecutionQueueStatus.APPROVED
              ? decidedAt
              : null,
          cancelledAt:
            targetQueueStatus === ExecutionQueueStatus.CANCELLED
              ? decidedAt
              : null,
        },
      });
      if (approval.plannedAgencyZoomCommand) {
        await tx.plannedAgencyZoomCommand.update({
          where: { id: approval.plannedAgencyZoomCommand.id },
          data: {
            lifecycleState:
              targetQueueStatus === ExecutionQueueStatus.APPROVED
                ? PlannedCommandLifecycle.APPROVED
                : PlannedCommandLifecycle.CANCELLED,
          },
        });
      }
    }
    await recordOperatingEvent(tx, context, {
      leadId: approval.leadId,
      auditType: AuditEventType.APPROVAL_DECIDED,
      timelineType: TimelineEventType.APPROVAL_DECIDED,
      entityType: "ApprovalDecision",
      entityId: decision.id,
      summary: `${approval.type} approval ${resultingStatus.toLowerCase()}.`,
      metadata: {
        approvalRequestId: approval.id,
        decisionType: input.decisionType,
        previousStatus: approval.status,
        resultingStatus,
        reason: input.reason,
        queueItemId: approval.executionQueueItem?.id ?? null,
      },
    });
    return {
      approval: await tx.approvalRequest.findUniqueOrThrow({
        where: { id: approval.id },
      }),
      decision,
    };
  });
}

export async function transitionExecutionQueue(
  db: PrismaClient,
  context: CommandContext,
  rawInput: TransitionExecutionQueueInput,
) {
  const input = transitionExecutionQueueSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    const queueItem = await tx.agencyZoomExecutionQueueItem.findFirst({
      where: {
        id: input.queueItemId,
        agencyId: context.agencyId,
        lead: { agencyId: context.agencyId },
      },
      include: { approvalRequest: true },
    });
    if (!queueItem) throw new NotFoundError("Queue item not found.");
    requireExecutionQueueTransition(queueItem.status, input.toStatus);
    if (
      input.toStatus === ExecutionQueueStatus.EXECUTING &&
      queueItem.approvalRequest.status !== ApprovalRequestStatus.APPROVED
    ) {
      throw new AuthorizationError(
        "The queue item requires an approved request before execution.",
      );
    }
    const occurredAt = new Date();
    const safeFailure =
      input.toStatus === ExecutionQueueStatus.FAILED
        ? serializePersistenceSafeFailure({
            code: "LOCAL_QUEUE_FAILURE",
            message: input.errorMessage ?? "Local queue failure recorded.",
          })
        : undefined;
    const updated = await tx.agencyZoomExecutionQueueItem.update({
      where: { id: queueItem.id },
      data: {
        status: input.toStatus,
        attemptCount:
          input.toStatus === ExecutionQueueStatus.EXECUTING
            ? { increment: 1 }
            : undefined,
        executionStartedAt:
          input.toStatus === ExecutionQueueStatus.EXECUTING
            ? occurredAt
            : queueItem.executionStartedAt,
        completedAt:
          input.toStatus === ExecutionQueueStatus.COMPLETED ? occurredAt : null,
        cancelledAt:
          input.toStatus === ExecutionQueueStatus.CANCELLED ? occurredAt : null,
        lastError:
          input.toStatus === ExecutionQueueStatus.FAILED
            ? safeFailure?.summary
            : null,
        nextAttemptAt:
          input.toStatus === ExecutionQueueStatus.RETRY_PENDING
            ? input.nextAttemptAt
            : null,
      },
    });
    await recordOperatingEvent(tx, context, {
      leadId: queueItem.leadId,
      auditType: AuditEventType.EXECUTION_QUEUE_UPDATED,
      timelineType: TimelineEventType.EXECUTION_QUEUE_UPDATED,
      entityType: "AgencyZoomExecutionQueueItem",
      entityId: queueItem.id,
      summary: `Local AgencyZoom queue item moved from ${queueItem.status} to ${input.toStatus}.`,
      metadata: {
        fromStatus: queueItem.status,
        toStatus: input.toStatus,
        reason: input.reason,
        externalRequestSent: false,
      },
    });
    return updated;
  });
}

export async function createLicensedAgentHandoff(
  db: PrismaClient,
  context: CommandContext,
  rawInput: CreateHandoffInput,
) {
  const input = createHandoffSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    const lead = await requireLead(tx, context, input.leadId);
    if (input.assignedToUserId) {
      await requireAgencyMember(tx, context.agencyId, input.assignedToUserId);
    }
    if (input.workflowId) {
      const workflow = await tx.conversationWorkflow.findFirst({
        where: {
          id: input.workflowId,
          agencyId: context.agencyId,
          leadId: input.leadId,
        },
        select: { id: true },
      });
      if (!workflow)
        throw new NotFoundError("Conversation workflow not found.");
    }
    const plan = input.decisionPlanId
      ? await tx.decisionPlan.findFirst({
          where: {
            id: input.decisionPlanId,
            agencyId: context.agencyId,
            leadId: input.leadId,
          },
          include: { plannedAgencyZoomCommands: true },
        })
      : null;
    if (input.decisionPlanId && !plan) {
      throw new NotFoundError("Decision plan not found.");
    }
    const preferences = await tx.conversationMemoryEntry.findMany({
      where: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        category: {
          in: [
            "CUSTOMER_PREFERENCE",
            "COMMUNICATION_PREFERENCE",
            "CALLBACK_REQUEST",
          ],
        },
      },
      orderBy: { occurredAt: "asc" },
      select: { category: true, summary: true, details: true },
    });
    const handoff = await tx.licensedAgentHandoff.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        decisionPlanId: input.decisionPlanId,
        workflowId: input.workflowId,
        reason: input.reason,
        urgency: input.urgency,
        summary: input.summary,
        completedIntake: json({
          auto: lead.autoIntake?.completionState ?? "NOT_STARTED",
          home: lead.homeIntake?.completionState ?? "NOT_STARTED",
        }),
        missingInformation: json(plan?.missingInformation ?? []),
        customerPreferences: json(preferences),
        plannedAgencyZoomActions: json(
          plan?.plannedAgencyZoomCommands.map((command) => ({
            id: command.id,
            commandType: command.commandType,
            lifecycleState: command.lifecycleState,
          })) ?? [],
        ),
        assignedToUserId: input.assignedToUserId,
        createdByUserId: context.userId,
      },
    });
    await recordOperatingEvent(tx, context, {
      leadId: input.leadId,
      auditType: AuditEventType.HANDOFF_CREATED,
      timelineType: TimelineEventType.HANDOFF_CREATED,
      entityType: "LicensedAgentHandoff",
      entityId: handoff.id,
      summary: `Licensed-agent handoff created with ${input.urgency.toLowerCase()} urgency.`,
      metadata: {
        decisionPlanId: input.decisionPlanId ?? null,
        workflowId: input.workflowId ?? null,
        liveTransferPerformed: false,
      },
    });
    return handoff;
  });
}

export async function appendConversationMemory(
  db: PrismaClient,
  context: CommandContext,
  rawInput: AppendConversationMemoryInput,
) {
  const input = appendConversationMemorySchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await assertMembership(tx, context);
    await requireLead(tx, context, input.leadId);
    if (input.workflowId) {
      const workflow = await tx.conversationWorkflow.findFirst({
        where: {
          id: input.workflowId,
          agencyId: context.agencyId,
          leadId: input.leadId,
        },
        select: { id: true },
      });
      if (!workflow)
        throw new NotFoundError("Conversation workflow not found.");
    }
    const memory = await tx.conversationMemoryEntry.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        workflowId: input.workflowId,
        category: input.category,
        summary: input.summary,
        details: json({ notes: input.details ?? null }),
        source: input.source,
        capturedByUserId: context.userId,
      },
    });
    await recordOperatingEvent(tx, context, {
      leadId: input.leadId,
      auditType: AuditEventType.CONVERSATION_MEMORY_RECORDED,
      timelineType: TimelineEventType.CONVERSATION_MEMORY_RECORDED,
      entityType: "ConversationMemoryEntry",
      entityId: memory.id,
      summary: `${input.category} memory recorded.`,
      metadata: {
        workflowId: input.workflowId ?? null,
        source: input.source,
      },
    });
    return memory;
  });
}
