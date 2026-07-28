import "server-only";
import {
  CallbackStatus,
  ExecutionQueueStatus,
  HandoffStatus,
  OperatingPolicyStatus,
  Prisma,
} from "@/generated/prisma/client";
import type { AgencyContext } from "@/lib/auth/agency-context";
import { prisma } from "@/lib/prisma";

export async function getPolicyOperationsData(context: AgencyContext) {
  const agencyWhere = { agencyId: context.agencyId };
  const [
    policies,
    handoffs,
    callbacks,
    queueItems,
    simulationRuns,
    providerEvents,
    retentionMetadata,
    retentionPreviews,
    permissionGrants,
  ] = await Promise.all([
    prisma.avaPolicy.findMany({
      where: agencyWhere,
      orderBy: [
        { status: "asc" },
        { category: "asc" },
        { stableKey: "asc" },
        { version: "desc" },
      ],
      include: {
        author: { select: { id: true, name: true } },
        reviewer: { select: { id: true, name: true } },
        impactPreviews: {
          orderBy: { generatedAt: "desc" },
          take: 1,
        },
        objectionRules: { orderBy: { label: "asc" } },
        lifecycleEvents: {
          orderBy: { occurredAt: "desc" },
          take: 5,
          include: { actorUser: { select: { name: true } } },
        },
      },
    }),
    prisma.licensedAgentHandoff.findMany({
      where: agencyWhere,
      orderBy: { createdAt: "desc" },
      take: 12,
      include: {
        lead: { select: { id: true, firstName: true, lastName: true } },
        assignedToUser: { select: { name: true } },
        acceptedByUser: { select: { name: true } },
        callback: true,
        dispositionEvents: {
          orderBy: { occurredAt: "desc" },
          take: 4,
        },
      },
    }),
    prisma.callbackRecord.findMany({
      where: agencyWhere,
      orderBy: { customerRequestedAt: "asc" },
      take: 16,
      include: {
        lead: { select: { id: true, firstName: true, lastName: true } },
        assignedToUser: { select: { name: true } },
        attempts: { orderBy: { attemptNumber: "desc" } },
        statusEvents: {
          orderBy: { occurredAt: "desc" },
          take: 4,
        },
      },
    }),
    prisma.agencyZoomExecutionQueueItem.findMany({
      where: agencyWhere,
      orderBy: { createdAt: "desc" },
      take: 16,
      include: {
        lead: { select: { id: true, firstName: true, lastName: true } },
        plannedCommand: true,
        approvalRequest: true,
        reviewedBy: { select: { name: true } },
        operatorEvents: {
          orderBy: { occurredAt: "desc" },
          take: 6,
          include: { actorUser: { select: { name: true } } },
        },
      },
    }),
    prisma.simulationRun.findMany({
      where: agencyWhere,
      orderBy: { createdAt: "desc" },
      take: 4,
      include: {
        createdByUser: { select: { name: true } },
        sessions: { orderBy: { scenarioKey: "asc" } },
      },
    }),
    prisma.providerEvent.findMany({
      where: agencyWhere,
      orderBy: { occurredAt: "desc" },
      take: 20,
    }),
    prisma.retentionMetadata.findMany({
      where: agencyWhere,
      orderBy: { scheduledDeletionDate: "asc" },
      take: 20,
    }),
    prisma.retentionEligibilityPreview.findMany({
      where: agencyWhere,
      orderBy: { generatedAt: "desc" },
      take: 4,
    }),
    prisma.agencyPermissionGrant.findMany({
      where: { ...agencyWhere, revokedAt: null },
      orderBy: [
        { membership: { user: { name: "asc" } } },
        { permission: "asc" },
      ],
      include: {
        membership: {
          include: { user: { select: { name: true, email: true } } },
        },
      },
    }),
  ]);

  const activePolicies = policies.filter(
    (policy) => policy.status === OperatingPolicyStatus.ACTIVE,
  );
  const draftPolicies = policies.filter((policy) =>
    (
      [
        OperatingPolicyStatus.DRAFT,
        OperatingPolicyStatus.CHANGES_REQUESTED,
      ] as OperatingPolicyStatus[]
    ).includes(policy.status),
  );
  const reviewPolicies = policies.filter(
    (policy) => policy.status === OperatingPolicyStatus.SUBMITTED_FOR_REVIEW,
  );
  const scheduledPolicies = policies.filter(
    (policy) => policy.status === OperatingPolicyStatus.SCHEDULED,
  );
  const failedTransfers = handoffs.filter((handoff) =>
    (
      [
        HandoffStatus.NO_ANSWER,
        HandoffStatus.REJECTED_BY_AGENCY,
        HandoffStatus.CUSTOMER_DISCONNECTED,
        HandoffStatus.TECHNICAL_FAILURE,
        HandoffStatus.CALLBACK_REQUIRED,
      ] as HandoffStatus[]
    ).includes(handoff.status),
  );
  const transferQueue = handoffs.filter(
    (handoff) =>
      !(
        [
          HandoffStatus.COMPLETED,
          HandoffStatus.CANCELLED,
          HandoffStatus.CALLBACK_REQUIRED,
        ] as HandoffStatus[]
      ).includes(handoff.status),
  );
  const callbacksDue = callbacks.filter((callback) =>
    (
      [
        CallbackStatus.DUE_SOON,
        CallbackStatus.DUE,
        CallbackStatus.ASSIGNED,
        CallbackStatus.SCHEDULED,
      ] as CallbackStatus[]
    ).includes(callback.status),
  );
  const callbackHistory = callbacks.filter((callback) =>
    (
      [
        CallbackStatus.ATTEMPTED,
        CallbackStatus.REACHED,
        CallbackStatus.RESCHEDULED,
        CallbackStatus.COMPLETED,
        CallbackStatus.CANCELLED,
        CallbackStatus.FAILED,
        CallbackStatus.EXPIRED,
      ] as CallbackStatus[]
    ).includes(callback.status),
  );
  const queueReview = queueItems.filter((item) =>
    (
      [
        ExecutionQueueStatus.REVIEW_REQUIRED,
        ExecutionQueueStatus.QUEUED,
        ExecutionQueueStatus.FAILED,
        ExecutionQueueStatus.RETRY_PENDING,
        ExecutionQueueStatus.ON_HOLD,
      ] as ExecutionQueueStatus[]
    ).includes(item.status),
  );
  const approvalConflicts = policies.filter(
    (policy) =>
      policy.authorId &&
      policy.reviewerId &&
      policy.authorId === policy.reviewerId,
  );

  return {
    policies,
    activePolicies,
    draftPolicies,
    reviewPolicies,
    scheduledPolicies,
    handoffs,
    transferQueue,
    failedTransfers,
    callbacks,
    callbacksDue,
    callbackHistory,
    queueItems,
    queueReview,
    simulationRuns,
    providerEvents,
    retentionMetadata,
    retentionPreviews,
    permissionGrants,
    approvalConflicts,
    metrics: {
      policyDrafts: draftPolicies.length,
      awaitingReview: reviewPolicies.length,
      activePolicies: activePolicies.length,
      transferQueue: transferQueue.length,
      callbacksDue: callbacksDue.length,
      queueReview: queueReview.length,
      simulatedSessions: simulationRuns[0]?.sessions.length ?? 0,
      retentionApproaching: retentionMetadata.filter(
        (record) =>
          record.scheduledDeletionDate &&
          record.scheduledDeletionDate <=
            new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      ).length,
    },
  };
}

export function jsonObject(value: Prisma.JsonValue) {
  if (!value || Array.isArray(value) || typeof value !== "object") return {};
  return value as Record<string, Prisma.JsonValue>;
}
