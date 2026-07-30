import {
  ActorType,
  AgencyPermission,
  AuditEventType,
  CallbackAttemptOutcome,
  CallbackStatus,
  HandoffStatus,
  LeadStatus,
  Prisma,
  StructuredNoteCategory,
  TaskStatus,
  TaskType,
  TimelineEventType,
  type PrismaClient,
} from "@/generated/prisma/client";
import { appendAudit, appendLeadTimeline, asJson } from "@/lib/commands/audit";
import { requireAgencyPermission } from "@/lib/commands/authorization";
import {
  createCallbackSchema,
  createStructuredNoteSchema,
  recordCallbackAttemptSchema,
  transitionCallbackSchema,
  transitionHandoffSchema,
  type CreateCallbackInput,
  type CreateStructuredNoteInput,
  type RecordCallbackAttemptInput,
  type TransitionCallbackInput,
  type TransitionHandoffInput,
} from "@/lib/commands/operations-schemas";
import { AuthorizationError, NotFoundError } from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import {
  requireCallbackTransition,
  requireHandoffTransition,
} from "@/lib/operations/state-machines";
import { serializePersistenceSafeFailure } from "@/lib/privacy/persistence-sanitizer";

type Transaction = Prisma.TransactionClient;

async function requireLead(
  tx: Transaction,
  context: CommandContext,
  leadId: string,
) {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, agencyId: context.agencyId },
  });
  if (!lead) throw new NotFoundError("Lead not found for this agency.");
  return lead;
}

async function requireMember(
  tx: Transaction,
  context: CommandContext,
  userId: string,
) {
  const member = await tx.agencyMembership.findUnique({
    where: {
      userId_agencyId: { userId, agencyId: context.agencyId },
    },
  });
  if (!member) {
    throw new AuthorizationError(
      "The selected team member does not belong to this agency.",
    );
  }
}

export async function createCallback(
  db: PrismaClient,
  context: CommandContext,
  rawInput: CreateCallbackInput,
) {
  const input = createCallbackSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.CALLBACK_OPERATOR,
    );
    await requireLead(tx, context, input.leadId);
    if (input.assignedToUserId) {
      await requireMember(tx, context, input.assignedToUserId);
    }
    if (input.workflowId) {
      const workflow = await tx.conversationWorkflow.findFirst({
        where: {
          id: input.workflowId,
          agencyId: context.agencyId,
          leadId: input.leadId,
        },
      });
      if (!workflow)
        throw new NotFoundError("Conversation workflow not found.");
    }
    const status = input.assignedToUserId
      ? CallbackStatus.ASSIGNED
      : CallbackStatus.SCHEDULED;
    const callback = await tx.callbackRecord.create({
      data: {
        agencyId: context.agencyId,
        leadId: input.leadId,
        workflowId: input.workflowId,
        status,
        customerRequestedAt: input.customerRequestedAt,
        timezone: input.timezone,
        reason: input.reason,
        assignedToUserId: input.assignedToUserId,
        preferredCommunicationMethod: input.preferredCommunicationMethod,
        notes: input.notes,
        agencyZoomCommandReferences: asJson(input.agencyZoomCommandReferences),
        createdByUserId: context.userId,
        statusEvents: {
          create: {
            agencyId: context.agencyId,
            fromStatus: CallbackStatus.REQUESTED,
            toStatus: status,
            actorUserId: context.userId,
            reason: "Callback created and scheduled.",
          },
        },
      },
    });
    await tx.lead.update({
      where: { id: input.leadId },
      data: {
        nextCallbackAt: input.customerRequestedAt,
        version: { increment: 1 },
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.CALLBACK_CREATED,
      entityType: "CallbackRecord",
      entityId: callback.id,
      leadId: input.leadId,
      summary: "Texas callback scheduled; no automatic contact was initiated.",
      metadata: {
        status,
        timezone: callback.timezone,
        externalContactInitiated: false,
      },
    });
    await appendLeadTimeline(tx, context, {
      leadId: input.leadId,
      eventType: TimelineEventType.CALLBACK_CREATED,
      summary: "Callback record created.",
      metadata: { callbackId: callback.id, status },
    });
    return callback;
  });
}

export async function transitionCallback(
  db: PrismaClient,
  context: CommandContext,
  rawInput: TransitionCallbackInput,
) {
  const input = transitionCallbackSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.CALLBACK_OPERATOR,
    );
    const callback = await tx.callbackRecord.findFirst({
      where: { id: input.callbackId, agencyId: context.agencyId },
    });
    if (!callback) throw new NotFoundError("Callback not found.");
    requireCallbackTransition(callback.status, input.toStatus);
    if (input.assignedToUserId) {
      await requireMember(tx, context, input.assignedToUserId);
    }
    const updated = await tx.callbackRecord.update({
      where: { id: callback.id },
      data: {
        status: input.toStatus,
        assignedToUserId: input.assignedToUserId ?? callback.assignedToUserId,
        customerRequestedAt:
          input.customerRequestedAt ?? callback.customerRequestedAt,
        completionDisposition: input.completionDisposition,
      },
    });
    await tx.callbackStatusEvent.create({
      data: {
        agencyId: context.agencyId,
        callbackId: callback.id,
        fromStatus: callback.status,
        toStatus: input.toStatus,
        actorUserId: context.userId,
        reason: input.reason,
        metadata: asJson({
          assignedToUserId: input.assignedToUserId ?? null,
          customerRequestedAt: input.customerRequestedAt?.toISOString() ?? null,
        }),
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.CALLBACK_STATUS_CHANGED,
      entityType: "CallbackRecord",
      entityId: callback.id,
      leadId: callback.leadId,
      summary: `Callback moved from ${callback.status} to ${input.toStatus}.`,
      metadata: { reason: input.reason },
    });
    await appendLeadTimeline(tx, context, {
      leadId: callback.leadId,
      eventType: TimelineEventType.CALLBACK_STATUS_CHANGED,
      summary: `Callback status changed to ${input.toStatus}.`,
      metadata: { callbackId: callback.id, reason: input.reason },
    });
    return updated;
  });
}

export async function recordCallbackAttempt(
  db: PrismaClient,
  context: CommandContext,
  rawInput: RecordCallbackAttemptInput,
) {
  const input = recordCallbackAttemptSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.CALLBACK_OPERATOR,
    );
    const callback = await tx.callbackRecord.findFirst({
      where: { id: input.callbackId, agencyId: context.agencyId },
      include: { _count: { select: { attempts: true } } },
    });
    if (!callback) throw new NotFoundError("Callback not found.");
    const attempt = await tx.callbackAttempt.create({
      data: {
        agencyId: context.agencyId,
        callbackId: callback.id,
        actorUserId: context.userId,
        attemptNumber: callback._count.attempts + 1,
        outcome: input.outcome,
        notes: input.notes,
      },
    });
    const outcomeStatus =
      input.outcome === CallbackAttemptOutcome.REACHED
        ? CallbackStatus.REACHED
        : input.outcome === CallbackAttemptOutcome.RESCHEDULED
          ? CallbackStatus.RESCHEDULED
          : CallbackStatus.ATTEMPTED;
    let currentStatus = callback.status;
    if (currentStatus !== CallbackStatus.ATTEMPTED) {
      requireCallbackTransition(currentStatus, CallbackStatus.ATTEMPTED);
      await tx.callbackRecord.update({
        where: { id: callback.id },
        data: { status: CallbackStatus.ATTEMPTED },
      });
      await tx.callbackStatusEvent.create({
        data: {
          agencyId: context.agencyId,
          callbackId: callback.id,
          fromStatus: currentStatus,
          toStatus: CallbackStatus.ATTEMPTED,
          actorUserId: context.userId,
          reason: `Callback attempt ${attempt.attemptNumber} recorded.`,
        },
      });
      currentStatus = CallbackStatus.ATTEMPTED;
    }
    if (outcomeStatus !== currentStatus) {
      requireCallbackTransition(currentStatus, outcomeStatus);
      await tx.callbackRecord.update({
        where: { id: callback.id },
        data: { status: outcomeStatus },
      });
      await tx.callbackStatusEvent.create({
        data: {
          agencyId: context.agencyId,
          callbackId: callback.id,
          fromStatus: currentStatus,
          toStatus: outcomeStatus,
          actorUserId: context.userId,
          reason: `Callback attempt ${attempt.attemptNumber} outcome recorded.`,
        },
      });
    }
    await appendAudit(tx, context, {
      eventType: AuditEventType.CALLBACK_ATTEMPT_RECORDED,
      entityType: "CallbackAttempt",
      entityId: attempt.id,
      leadId: callback.leadId,
      summary: `Callback attempt ${attempt.attemptNumber} recorded as ${input.outcome}.`,
    });
    await appendLeadTimeline(tx, context, {
      leadId: callback.leadId,
      eventType: TimelineEventType.CALLBACK_ATTEMPT_RECORDED,
      summary: `Callback attempt ${attempt.attemptNumber}: ${input.outcome}.`,
      metadata: { callbackId: callback.id },
    });
    return attempt;
  });
}

export async function transitionHandoffDisposition(
  db: PrismaClient,
  context: CommandContext,
  rawInput: TransitionHandoffInput,
) {
  const input = transitionHandoffSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.HANDOFF_OPERATOR,
    );
    const handoff = await tx.licensedAgentHandoff.findFirst({
      where: { id: input.handoffId, agencyId: context.agencyId },
    });
    if (!handoff) throw new NotFoundError("Handoff not found.");
    requireHandoffTransition(handoff.status, input.toStatus);
    if (input.acceptingEmployeeId) {
      await requireMember(tx, context, input.acceptingEmployeeId);
    }

    let callbackId = handoff.callbackId;
    if (input.toStatus === HandoffStatus.CALLBACK_REQUIRED && !callbackId) {
      if (!input.callbackAt || !input.callbackTimezone) {
        throw new Error(
          "Callback date and Texas timezone are required for callback recovery.",
        );
      }
      const callback = await tx.callbackRecord.create({
        data: {
          agencyId: context.agencyId,
          leadId: handoff.leadId,
          workflowId: handoff.workflowId,
          status: CallbackStatus.SCHEDULED,
          customerRequestedAt: input.callbackAt,
          timezone: input.callbackTimezone,
          reason: "Recoverable agency transfer did not complete.",
          assignedToUserId: handoff.assignedToUserId,
          preferredCommunicationMethod: "PHONE",
          notes: handoff.summary,
          agencyZoomCommandReferences: asJson([
            {
              commandType: "CREATE_AGENCY_ZOOM_TASK",
              lifecycle: "RECOMMENDED",
              externalExecution: false,
            },
          ]),
          createdByUserId: context.userId,
          statusEvents: {
            create: {
              agencyId: context.agencyId,
              fromStatus: CallbackStatus.REQUESTED,
              toStatus: CallbackStatus.SCHEDULED,
              actorUserId: context.userId,
              reason: "Created after recoverable transfer failure.",
            },
          },
        },
      });
      callbackId = callback.id;
      await tx.task.create({
        data: {
          agencyId: context.agencyId,
          leadId: handoff.leadId,
          assigneeId: handoff.assignedToUserId,
          type: TaskType.CALLBACK,
          status: TaskStatus.OPEN,
          title: "Recover failed transfer with a callback",
          dueAt: input.callbackAt,
        },
      });
    }

    const safeFailure = input.failureReason
      ? serializePersistenceSafeFailure({
          code: "HANDOFF_FAILURE",
          message: input.failureReason,
        })
      : undefined;
    const updated = await tx.licensedAgentHandoff.update({
      where: { id: handoff.id },
      data: {
        status: input.toStatus,
        attemptedDestination:
          input.attemptedDestination ?? handoff.attemptedDestination,
        acceptedByUserId: input.acceptingEmployeeId ?? handoff.acceptedByUserId,
        customerStatus: input.customerStatus ?? handoff.customerStatus,
        transferDurationSeconds:
          input.transferDurationSeconds ?? handoff.transferDurationSeconds,
        summaryDelivered: input.summaryDelivered ?? handoff.summaryDelivered,
        completionReason: input.completionReason ?? handoff.completionReason,
        failureReason: safeFailure?.summary ?? handoff.failureReason,
        retryEligible: input.retryEligible ?? handoff.retryEligible,
        callbackId,
      },
    });
    await tx.handoffDispositionEvent.create({
      data: {
        agencyId: context.agencyId,
        handoffId: handoff.id,
        fromStatus: handoff.status,
        toStatus: input.toStatus,
        actorUserId: context.userId,
        reason: input.reason,
        attemptedDestination: input.attemptedDestination,
        acceptingEmployeeId: input.acceptingEmployeeId,
        customerStatus: input.customerStatus,
        transferDurationSeconds: input.transferDurationSeconds,
        summaryDelivered: input.summaryDelivered,
        completionReason: input.completionReason,
        failureReason: safeFailure?.summary,
        retryEligible: input.retryEligible,
        metadata: asJson({
          simulated: true,
          liveTransferPerformed: false,
          callbackId,
        }),
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.HANDOFF_DISPOSITION_CHANGED,
      entityType: "LicensedAgentHandoff",
      entityId: handoff.id,
      leadId: handoff.leadId,
      summary: `Local handoff moved from ${handoff.status} to ${input.toStatus}.`,
      metadata: {
        reason: input.reason,
        liveTransferPerformed: false,
        callbackId,
      },
    });
    await appendLeadTimeline(tx, context, {
      leadId: handoff.leadId,
      eventType: TimelineEventType.HANDOFF_DISPOSITION_CHANGED,
      summary: `Handoff disposition changed to ${input.toStatus}.`,
      metadata: { handoffId: handoff.id, callbackId },
    });
    return updated;
  });
}

export async function createStructuredCrmNote(
  db: PrismaClient,
  context: CommandContext,
  rawInput: CreateStructuredNoteInput,
) {
  const input = createStructuredNoteSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.HANDOFF_OPERATOR,
    );
    const lead = await requireLead(tx, context, input.leadId);
    const note = await tx.structuredCrmNote.create({
      data: {
        agencyId: context.agencyId,
        leadId: lead.id,
        workflowId: input.workflowId,
        category: input.category,
        structuredFields: asJson(input.structuredFields),
        summary: input.summary,
        confidence: input.confidence,
        customerConfirmed: input.customerConfirmed,
        agencyVisible: input.agencyVisible,
        agencyZoomCommandMapping: asJson({
          ...input.agencyZoomCommandMapping,
          lifecycle: "RECOMMENDED",
          externalExecution: false,
        }),
        creatorType: ActorType.HUMAN,
        createdByUserId: context.userId,
      },
    });
    if (input.category === StructuredNoteCategory.DO_NOT_CONTACT_REQUEST) {
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: LeadStatus.DO_NOT_CONTACT,
          nextCallbackAt: null,
          version: { increment: 1 },
        },
      });
    }
    await appendAudit(tx, context, {
      eventType: AuditEventType.STRUCTURED_NOTE_CREATED,
      entityType: "StructuredCrmNote",
      entityId: note.id,
      leadId: lead.id,
      summary: `Structured ${input.category} note created locally.`,
      metadata: {
        sentToAgencyZoom: false,
        doNotContactApplied:
          input.category === StructuredNoteCategory.DO_NOT_CONTACT_REQUEST,
      },
    });
    await appendLeadTimeline(tx, context, {
      leadId: lead.id,
      eventType: TimelineEventType.STRUCTURED_NOTE_CREATED,
      summary: `Structured ${input.category} note created.`,
      metadata: { noteId: note.id, sentToAgencyZoom: false },
    });
    return note;
  });
}

export async function resolveTransferTimeout(
  db: PrismaClient,
  agencyId: string,
  effectiveAt = new Date(),
) {
  const agency = await db.agency.findUnique({
    where: { id: agencyId },
    select: { districtId: true },
  });
  if (!agency) throw new NotFoundError("Agency not found.");
  const configurations = await db.transferTimeoutConfiguration.findMany({
    where: {
      enabled: true,
      OR: [
        { scope: "AGENCY", agencyId },
        ...(agency.districtId
          ? [{ scope: "DISTRICT" as const, districtId: agency.districtId }]
          : []),
        { scope: "SYSTEM", agencyId: null, districtId: null },
      ],
      AND: [
        {
          OR: [
            { effectiveDate: null },
            { effectiveDate: { lte: effectiveAt } },
          ],
        },
      ],
    },
    orderBy: [{ version: "desc" }],
  });
  const selected =
    configurations.find((item) => item.scope === "AGENCY") ??
    configurations.find((item) => item.scope === "DISTRICT") ??
    configurations.find((item) => item.scope === "SYSTEM");
  return {
    timeoutSeconds: selected?.timeoutSeconds ?? 15,
    source: selected?.scope ?? "SYSTEM_DEFAULT",
    configurationId: selected?.id ?? null,
  };
}
