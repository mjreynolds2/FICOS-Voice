import {
  AgencyPermission,
  ApprovalRequestStatus,
  AuditEventType,
  ExecutionQueueStatus,
  QueueOperatorAction,
  TimelineEventType,
  type PrismaClient,
} from "@/generated/prisma/client";
import { appendAudit, appendLeadTimeline, asJson } from "@/lib/commands/audit";
import { requireAgencyPermission } from "@/lib/commands/authorization";
import {
  operateQueueItemSchema,
  type OperateQueueItemInput,
} from "@/lib/commands/queue-schemas";
import {
  AuthorizationError,
  InvalidTransitionError,
  NotFoundError,
} from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { requireExecutionQueueTransition } from "@/lib/ava/state-machine";
import { serializePersistenceSafeFailure } from "@/lib/privacy/persistence-sanitizer";

function queueTarget(
  action: QueueOperatorAction,
  item: {
    status: ExecutionQueueStatus;
    statusBeforeHold: ExecutionQueueStatus | null;
  },
) {
  switch (action) {
    case QueueOperatorAction.REVIEW:
      return item.status === ExecutionQueueStatus.REVIEW_REQUIRED
        ? ExecutionQueueStatus.QUEUED
        : item.status;
    case QueueOperatorAction.APPROVE:
      return ExecutionQueueStatus.APPROVED;
    case QueueOperatorAction.REJECT:
      return ExecutionQueueStatus.REJECTED;
    case QueueOperatorAction.CANCEL:
      return ExecutionQueueStatus.CANCELLED;
    case QueueOperatorAction.RETRY:
      return ExecutionQueueStatus.RETRY_PENDING;
    case QueueOperatorAction.MARK_FAILED:
      return ExecutionQueueStatus.FAILED;
    case QueueOperatorAction.PLACE_ON_HOLD:
      return ExecutionQueueStatus.ON_HOLD;
    case QueueOperatorAction.RELEASE_HOLD:
      return item.statusBeforeHold ?? ExecutionQueueStatus.REVIEW_REQUIRED;
  }
}

export async function operateQueueItem(
  db: PrismaClient,
  context: CommandContext,
  rawInput: OperateQueueItemInput,
) {
  const input = operateQueueItemSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(tx, context, AgencyPermission.QUEUE_OPERATOR);
    const item = await tx.agencyZoomExecutionQueueItem.findFirst({
      where: {
        id: input.queueItemId,
        agencyId: context.agencyId,
        lead: { agencyId: context.agencyId },
      },
      include: { approvalRequest: true },
    });
    if (!item) throw new NotFoundError("Queue item not found.");
    if (
      input.action === QueueOperatorAction.APPROVE &&
      item.approvalRequest.status !== ApprovalRequestStatus.APPROVED
    ) {
      throw new AuthorizationError(
        "Queue approval requires a separately approved command request.",
      );
    }
    if (
      input.action === QueueOperatorAction.APPROVE &&
      item.approvalRequest.requestedByUserId === context.userId
    ) {
      throw new AuthorizationError(
        "The command requester may not perform the queue approval.",
      );
    }
    if (
      input.action === QueueOperatorAction.RELEASE_HOLD &&
      item.status !== ExecutionQueueStatus.ON_HOLD
    ) {
      throw new InvalidTransitionError("Only held items can be released.");
    }
    if (
      input.action === QueueOperatorAction.PLACE_ON_HOLD &&
      item.status === ExecutionQueueStatus.ON_HOLD
    ) {
      throw new InvalidTransitionError("The queue item is already on hold.");
    }

    const toStatus = queueTarget(input.action, item);
    if (toStatus !== item.status) {
      requireExecutionQueueTransition(item.status, toStatus);
    }
    const occurredAt = new Date();
    const safeFailure =
      input.action === QueueOperatorAction.MARK_FAILED
        ? serializePersistenceSafeFailure({
            code: "LOCAL_QUEUE_FAILURE",
            message: input.failureMessage ?? input.reason,
          })
        : undefined;
    const updated = await tx.agencyZoomExecutionQueueItem.update({
      where: { id: item.id },
      data: {
        status: toStatus,
        statusBeforeHold:
          input.action === QueueOperatorAction.PLACE_ON_HOLD
            ? item.status
            : input.action === QueueOperatorAction.RELEASE_HOLD
              ? null
              : item.statusBeforeHold,
        reviewedByUserId: context.userId,
        reviewedAt: occurredAt,
        approvedAt:
          input.action === QueueOperatorAction.APPROVE
            ? occurredAt
            : item.approvedAt,
        cancelledAt:
          input.action === QueueOperatorAction.CANCEL
            ? occurredAt
            : item.cancelledAt,
        holdReason:
          input.action === QueueOperatorAction.PLACE_ON_HOLD
            ? input.reason
            : input.action === QueueOperatorAction.RELEASE_HOLD
              ? null
              : item.holdReason,
        lastError:
          input.action === QueueOperatorAction.MARK_FAILED
            ? safeFailure?.summary
            : item.lastError,
        nextAttemptAt:
          input.action === QueueOperatorAction.RETRY
            ? input.nextAttemptAt
            : item.nextAttemptAt,
      },
    });
    await tx.queueOperatorEvent.create({
      data: {
        agencyId: context.agencyId,
        queueItemId: item.id,
        action: input.action,
        fromStatus: item.status,
        toStatus,
        actorUserId: context.userId,
        reason: input.reason,
        validation: item.validationResult ?? undefined,
        metadata: asJson({
          simulatedExecutionOnly: true,
          externalRequestSent: false,
          payloadInspected: input.action === QueueOperatorAction.REVIEW,
        }),
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.EXECUTION_QUEUE_UPDATED,
      entityType: "AgencyZoomExecutionQueueItem",
      entityId: item.id,
      leadId: item.leadId,
      summary: `Queue operator action ${input.action}: ${item.status} to ${toStatus}.`,
      metadata: {
        reason: input.reason,
        externalRequestSent: false,
        realExecutionAvailable: false,
      },
    });
    await appendLeadTimeline(tx, context, {
      leadId: item.leadId,
      eventType: TimelineEventType.EXECUTION_QUEUE_UPDATED,
      summary: `Local CRM queue action: ${input.action}.`,
      metadata: { queueItemId: item.id, fromStatus: item.status, toStatus },
    });
    return updated;
  });
}
