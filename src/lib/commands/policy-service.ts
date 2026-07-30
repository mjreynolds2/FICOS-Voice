import {
  ActorType,
  AgencyPermission,
  AuditEventType,
  OperatingPolicyStatus,
  PolicyApprovalStatus,
  PolicyLifecycleAction,
  Prisma,
  type AvaPolicy,
  type PrismaClient,
} from "@/generated/prisma/client";
import { appendAudit, asJson } from "@/lib/commands/audit";
import { requireAgencyPermission } from "@/lib/commands/authorization";
import {
  activatePolicySchema,
  createPolicyVersionSchema,
  policyReasonSchema,
  reviewPolicySchema,
  schedulePolicySchema,
  updatePolicyDraftSchema,
  type ActivatePolicyInput,
  type CreatePolicyVersionInput,
  type PolicyReasonInput,
  type ReviewPolicyInput,
  type SchedulePolicyInput,
  type UpdatePolicyDraftInput,
} from "@/lib/commands/policy-schemas";
import {
  AuthorizationError,
  ConflictError,
  InvalidTransitionError,
  NotFoundError,
} from "@/lib/commands/errors";
import type { CommandContext } from "@/lib/commands/lead-service";
import { createCorrelationIds } from "@/lib/observability/correlation";
import { sanitizeBusinessAuditMetadata } from "@/lib/privacy/persistence-sanitizer";
import { analyzePolicyImpact } from "@/lib/policies/policy-validation";
import type { PolicySnapshot } from "@/lib/policies/policy-types";
import {
  compareSimulationPolicySets,
  runDeterministicSimulations,
  type SimulationPolicySet,
} from "@/lib/simulations";

type Transaction = Prisma.TransactionClient;

function configuration(value: Prisma.JsonValue): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== "object") return {};
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function snapshot(policy: AvaPolicy): PolicySnapshot {
  return {
    stableKey: policy.stableKey,
    version: policy.version,
    category: policy.category,
    enabled: policy.enabled,
    configuration: configuration(policy.configuration),
  };
}

function policySet(policies: readonly AvaPolicy[]): SimulationPolicySet {
  return Object.fromEntries(
    policies
      .filter((policy) => policy.enabled)
      .map((policy) => [policy.stableKey, configuration(policy.configuration)]),
  );
}

async function requirePolicy(
  tx: Transaction,
  context: CommandContext,
  policyId: string,
) {
  const policy = await tx.avaPolicy.findFirst({
    where: { id: policyId, agencyId: context.agencyId },
  });
  if (!policy) throw new NotFoundError("Policy not found for this agency.");
  return policy;
}

async function lifecycle(
  tx: Transaction,
  context: CommandContext,
  policy: AvaPolicy,
  action: PolicyLifecycleAction,
  toStatus: OperatingPolicyStatus,
  reason: string,
  metadata?: unknown,
) {
  await tx.policyLifecycleEvent.create({
    data: {
      agencyId: context.agencyId,
      policyId: policy.id,
      action,
      fromStatus: policy.status,
      toStatus,
      actorUserId: context.userId,
      reason,
      metadata: metadata === undefined ? undefined : asJson(metadata),
    },
  });
}

export async function createPolicyVersion(
  db: PrismaClient,
  context: CommandContext,
  rawInput: CreatePolicyVersionInput,
) {
  const input = createPolicyVersionSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(tx, context, AgencyPermission.POLICY_AUTHOR);
    let source: AvaPolicy | null = null;
    if (input.basedOnPolicyId) {
      source = await requirePolicy(tx, context, input.basedOnPolicyId);
      if (
        source.stableKey !== input.stableKey ||
        source.category !== input.category
      ) {
        throw new ConflictError(
          "A new policy version must retain its stable key and category.",
        );
      }
    }
    const latest = await tx.avaPolicy.aggregate({
      where: { agencyId: context.agencyId, stableKey: input.stableKey },
      _max: { version: true },
    });
    const policy = await tx.avaPolicy.create({
      data: {
        agencyId: context.agencyId,
        stableKey: input.stableKey,
        version: (latest._max.version ?? 0) + 1,
        category: input.category,
        title: input.title,
        description: input.description,
        configuration: asJson(input.configuration),
        effectiveDate: input.effectiveDate,
        expirationDate: input.expirationDate,
        enabled: input.enabled,
        authorId: context.userId,
        status: OperatingPolicyStatus.DRAFT,
        approvalStatus: PolicyApprovalStatus.NOT_SUBMITTED,
      },
    });
    await lifecycle(
      tx,
      context,
      policy,
      PolicyLifecycleAction.CREATED,
      policy.status,
      source
        ? `Draft version created from policy version ${source.version}.`
        : "Policy draft created.",
      { basedOnPolicyId: source?.id ?? null },
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_CREATED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} created as a draft.`,
      metadata: { sourcePolicyId: source?.id ?? null },
    });
    return policy;
  });
}

export async function updatePolicyDraft(
  db: PrismaClient,
  context: CommandContext,
  rawInput: UpdatePolicyDraftInput,
) {
  const input = updatePolicyDraftSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(tx, context, AgencyPermission.POLICY_AUTHOR);
    const policy = await requirePolicy(tx, context, input.policyId);
    if (
      policy.status !== OperatingPolicyStatus.DRAFT &&
      policy.status !== OperatingPolicyStatus.CHANGES_REQUESTED
    ) {
      throw new InvalidTransitionError(
        "Only draft or changes-requested policy versions can be edited.",
      );
    }
    if (policy.authorId !== context.userId) {
      throw new AuthorizationError(
        "Only the policy author may edit this draft.",
      );
    }
    const updated = await tx.avaPolicy.update({
      where: { id: policy.id },
      data: {
        title: input.title,
        description: input.description,
        configuration: asJson(input.configuration),
        effectiveDate: input.effectiveDate,
        expirationDate: input.expirationDate,
        enabled: input.enabled,
        status: OperatingPolicyStatus.DRAFT,
        approvalStatus: PolicyApprovalStatus.NOT_SUBMITTED,
        reviewerId: null,
        reviewedAt: null,
        contentRevision: { increment: 1 },
      },
    });
    await lifecycle(
      tx,
      context,
      policy,
      PolicyLifecycleAction.UPDATED,
      updated.status,
      "Policy draft content updated.",
      { contentRevision: updated.contentRevision },
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_UPDATED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} draft updated.`,
      metadata: { contentRevision: updated.contentRevision },
    });
    return updated;
  });
}

export async function submitPolicyForReview(
  db: PrismaClient,
  context: CommandContext,
  rawInput: PolicyReasonInput,
) {
  const input = policyReasonSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(tx, context, AgencyPermission.POLICY_AUTHOR);
    const policy = await requirePolicy(tx, context, input.policyId);
    if (
      policy.authorId !== context.userId ||
      !(
        policy.status === OperatingPolicyStatus.DRAFT ||
        policy.status === OperatingPolicyStatus.CHANGES_REQUESTED
      )
    ) {
      throw new InvalidTransitionError(
        "Only the author may submit an editable policy version.",
      );
    }
    const updated = await tx.avaPolicy.update({
      where: { id: policy.id },
      data: {
        status: OperatingPolicyStatus.SUBMITTED_FOR_REVIEW,
        approvalStatus: PolicyApprovalStatus.PENDING,
        submittedAt: new Date(),
      },
    });
    await lifecycle(
      tx,
      context,
      policy,
      PolicyLifecycleAction.SUBMITTED,
      updated.status,
      input.reason,
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_SUBMITTED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} submitted for review.`,
      metadata: { reason: input.reason },
    });
    return updated;
  });
}

export async function reviewPolicy(
  db: PrismaClient,
  context: CommandContext,
  rawInput: ReviewPolicyInput,
) {
  const input = reviewPolicySchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.POLICY_REVIEWER,
    );
    const policy = await requirePolicy(tx, context, input.policyId);
    if (policy.status !== OperatingPolicyStatus.SUBMITTED_FOR_REVIEW) {
      throw new InvalidTransitionError("This policy is not awaiting review.");
    }
    if (policy.authorId === context.userId) {
      throw new AuthorizationError(
        "Authors may not approve their own policies.",
      );
    }
    const status =
      input.decision === "APPROVE"
        ? OperatingPolicyStatus.APPROVED
        : input.decision === "REQUEST_CHANGES"
          ? OperatingPolicyStatus.CHANGES_REQUESTED
          : OperatingPolicyStatus.REJECTED;
    const approvalStatus =
      input.decision === "APPROVE"
        ? PolicyApprovalStatus.APPROVED
        : input.decision === "REQUEST_CHANGES"
          ? PolicyApprovalStatus.CHANGES_REQUESTED
          : PolicyApprovalStatus.REJECTED;
    const action =
      input.decision === "APPROVE"
        ? PolicyLifecycleAction.APPROVED
        : input.decision === "REQUEST_CHANGES"
          ? PolicyLifecycleAction.CHANGES_REQUESTED
          : PolicyLifecycleAction.REJECTED;
    const updated = await tx.avaPolicy.update({
      where: { id: policy.id },
      data: {
        status,
        approvalStatus,
        reviewerId: context.userId,
        reviewedAt: new Date(),
      },
    });
    await lifecycle(tx, context, policy, action, status, input.reason);
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_REVIEWED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} review result: ${input.decision}.`,
      metadata: { decision: input.decision, reason: input.reason },
    });
    return updated;
  });
}

export async function generatePolicyImpactPreview(
  db: PrismaClient,
  context: CommandContext,
  rawInput: PolicyReasonInput,
) {
  const input = policyReasonSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.POLICY_REVIEWER,
    );
    const policy = await requirePolicy(tx, context, input.policyId);
    const activePolicies = await tx.avaPolicy.findMany({
      where: {
        agencyId: context.agencyId,
        status: OperatingPolicyStatus.ACTIVE,
        enabled: true,
      },
    });
    const impact = analyzePolicyImpact(
      snapshot(policy),
      activePolicies.map(snapshot),
    );
    const currentSet = policySet(activePolicies);
    const proposedSet = {
      ...currentSet,
      [policy.stableKey]: configuration(policy.configuration),
    };
    const [currentSimulationResults, proposedSimulationResults, comparisons] =
      await Promise.all([
        runDeterministicSimulations(currentSet),
        runDeterministicSimulations(proposedSet),
        compareSimulationPolicySets(currentSet, proposedSet),
      ]);
    const active = activePolicies.find(
      (candidate) => candidate.stableKey === policy.stableKey,
    );
    const preview = await tx.policyImpactPreview.create({
      data: {
        agencyId: context.agencyId,
        policyId: policy.id,
        generatedByUserId: context.userId,
        policyContentRevision: policy.contentRevision,
        activePolicyId: active?.id,
        effectiveDate: policy.effectiveDate,
        affectedAgencies: asJson([context.agencyId]),
        affectedConversationStates: asJson(impact.affectedConversationStates),
        affectedObjections: asJson(impact.affectedObjections),
        affectedTransferRules: asJson(impact.affectedTransferRules),
        affectedCallbackRules: asJson(impact.affectedCallbackRules),
        affectedSimulations: asJson(impact.affectedSimulations),
        conflicts: asJson(impact.conflicts),
        missingRequiredConfig: asJson(impact.missingRequiredConfiguration),
        rollbackTargetId: active?.id,
        validationWarnings: asJson(impact.warnings),
        currentSimulationResults: asJson(currentSimulationResults),
        proposedSimulationResults: asJson(proposedSimulationResults),
        behavioralDifferences: asJson(
          comparisons.filter((comparison) => comparison.changed),
        ),
        validForActivation:
          impact.conflicts.length === 0 &&
          impact.missingRequiredConfiguration.length === 0,
      },
    });
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_IMPACT_PREVIEWED,
      entityType: "PolicyImpactPreview",
      entityId: preview.id,
      summary: `Deterministic impact preview generated for ${policy.stableKey} version ${policy.version}.`,
      metadata: {
        policyId: policy.id,
        validForActivation: preview.validForActivation,
        reason: input.reason,
      },
    });
    return preview;
  });
}

async function requireCurrentValidPreview(tx: Transaction, policy: AvaPolicy) {
  const preview = await tx.policyImpactPreview.findFirst({
    where: {
      policyId: policy.id,
      policyContentRevision: policy.contentRevision,
      validForActivation: true,
    },
    orderBy: { generatedAt: "desc" },
  });
  if (!preview) {
    throw new ConflictError(
      "A current, valid impact preview is required before scheduling or activation.",
    );
  }
  return preview;
}

export async function schedulePolicyActivation(
  db: PrismaClient,
  context: CommandContext,
  rawInput: SchedulePolicyInput,
) {
  const input = schedulePolicySchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.POLICY_ADMINISTRATOR,
    );
    const policy = await requirePolicy(tx, context, input.policyId);
    if (
      policy.status !== OperatingPolicyStatus.APPROVED ||
      policy.approvalStatus !== PolicyApprovalStatus.APPROVED
    ) {
      throw new InvalidTransitionError(
        "Only an approved policy can be scheduled.",
      );
    }
    await requireCurrentValidPreview(tx, policy);
    const updated = await tx.avaPolicy.update({
      where: { id: policy.id },
      data: {
        status: OperatingPolicyStatus.SCHEDULED,
        effectiveDate: input.activationAt,
        scheduledAt: new Date(),
      },
    });
    await lifecycle(
      tx,
      context,
      policy,
      PolicyLifecycleAction.SCHEDULED,
      updated.status,
      input.reason,
      { activationAt: input.activationAt },
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_SCHEDULED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} scheduled.`,
      metadata: { activationAt: input.activationAt, reason: input.reason },
    });
    return updated;
  });
}

export async function activatePolicy(
  db: PrismaClient,
  context: CommandContext,
  rawInput: ActivatePolicyInput,
) {
  const input = activatePolicySchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.POLICY_ADMINISTRATOR,
    );
    if (input.emergencyOverride) {
      await requireAgencyPermission(
        tx,
        context,
        AgencyPermission.POLICY_EMERGENCY_OVERRIDE,
      );
    }
    const policy = await requirePolicy(tx, context, input.policyId);
    if (
      !(
        policy.status === OperatingPolicyStatus.APPROVED ||
        policy.status === OperatingPolicyStatus.SCHEDULED
      ) ||
      policy.approvalStatus !== PolicyApprovalStatus.APPROVED
    ) {
      throw new InvalidTransitionError(
        "Activation requires a separately approved policy.",
      );
    }
    await requireCurrentValidPreview(tx, policy);
    const now = new Date();
    if (
      policy.effectiveDate &&
      policy.effectiveDate > now &&
      !input.emergencyOverride
    ) {
      throw new InvalidTransitionError(
        "The policy effective date has not arrived.",
      );
    }
    const active = await tx.avaPolicy.findFirst({
      where: {
        agencyId: context.agencyId,
        stableKey: policy.stableKey,
        status: OperatingPolicyStatus.ACTIVE,
      },
    });
    if (active) {
      await tx.avaPolicy.update({
        where: { id: active.id },
        data: {
          status: OperatingPolicyStatus.SUPERSEDED,
          supersededById: policy.id,
        },
      });
      await lifecycle(
        tx,
        context,
        active,
        PolicyLifecycleAction.SUPERSEDED,
        OperatingPolicyStatus.SUPERSEDED,
        `Superseded by version ${policy.version}.`,
        { supersededByPolicyId: policy.id },
      );
      await appendAudit(tx, context, {
        eventType: AuditEventType.POLICY_SUPERSEDED,
        entityType: "AvaPolicy",
        entityId: active.id,
        summary: `${active.stableKey} version ${active.version} superseded by version ${policy.version}.`,
      });
    }
    const updated = await tx.avaPolicy.update({
      where: { id: policy.id },
      data: {
        status: OperatingPolicyStatus.ACTIVE,
        enabled: true,
        activatedAt: now,
      },
    });
    await lifecycle(
      tx,
      context,
      policy,
      input.emergencyOverride
        ? PolicyLifecycleAction.EMERGENCY_OVERRIDE
        : PolicyLifecycleAction.ACTIVATED,
      updated.status,
      input.reason,
      { emergencyOverride: input.emergencyOverride },
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_ACTIVATED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} activated.`,
      metadata: {
        emergencyOverride: input.emergencyOverride,
        reason: input.reason,
      },
    });
    return updated;
  });
}

export async function createPolicyRollbackVersion(
  db: PrismaClient,
  context: CommandContext,
  rawInput: PolicyReasonInput,
) {
  const input = policyReasonSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.POLICY_ADMINISTRATOR,
    );
    const target = await requirePolicy(tx, context, input.policyId);
    if (
      target.approvalStatus !== PolicyApprovalStatus.APPROVED &&
      !(
        target.status === OperatingPolicyStatus.ACTIVE ||
        target.status === OperatingPolicyStatus.SUPERSEDED ||
        target.status === OperatingPolicyStatus.RETIRED
      )
    ) {
      throw new InvalidTransitionError(
        "Rollback targets must have been approved.",
      );
    }
    const latest = await tx.avaPolicy.aggregate({
      where: {
        agencyId: context.agencyId,
        stableKey: target.stableKey,
      },
      _max: { version: true },
    });
    const rollback = await tx.avaPolicy.create({
      data: {
        agencyId: context.agencyId,
        stableKey: target.stableKey,
        version: (latest._max.version ?? 0) + 1,
        category: target.category,
        title: `${target.title} (rollback candidate)`,
        description: target.description,
        configuration: asJson(target.configuration),
        effectiveDate: null,
        expirationDate: target.expirationDate,
        enabled: target.enabled,
        status: OperatingPolicyStatus.APPROVED,
        approvalStatus: PolicyApprovalStatus.APPROVED,
        authorId: context.userId,
        reviewerId: target.reviewerId,
        reviewedAt: target.reviewedAt,
        rollbackOfId: target.id,
      },
    });
    await lifecycle(
      tx,
      context,
      rollback,
      PolicyLifecycleAction.ROLLBACK_CREATED,
      rollback.status,
      input.reason,
      { rollbackTargetId: target.id },
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_ROLLBACK_CREATED,
      entityType: "AvaPolicy",
      entityId: rollback.id,
      summary: `Rollback candidate ${rollback.stableKey} version ${rollback.version} created.`,
      metadata: { rollbackTargetId: target.id, reason: input.reason },
    });
    return rollback;
  });
}

export async function retirePolicy(
  db: PrismaClient,
  context: CommandContext,
  rawInput: PolicyReasonInput,
) {
  const input = policyReasonSchema.parse(rawInput);
  return db.$transaction(async (tx) => {
    await requireAgencyPermission(
      tx,
      context,
      AgencyPermission.POLICY_ADMINISTRATOR,
    );
    const policy = await requirePolicy(tx, context, input.policyId);
    if (!(
      policy.status === OperatingPolicyStatus.ACTIVE ||
      policy.status === OperatingPolicyStatus.SUPERSEDED ||
      policy.status === OperatingPolicyStatus.APPROVED ||
      policy.status === OperatingPolicyStatus.SCHEDULED
    )) {
      throw new InvalidTransitionError("This policy cannot be retired.");
    }
    const updated = await tx.avaPolicy.update({
      where: { id: policy.id },
      data: { status: OperatingPolicyStatus.RETIRED, enabled: false },
    });
    await lifecycle(
      tx,
      context,
      policy,
      PolicyLifecycleAction.RETIRED,
      updated.status,
      input.reason,
    );
    await appendAudit(tx, context, {
      eventType: AuditEventType.POLICY_RETIRED,
      entityType: "AvaPolicy",
      entityId: policy.id,
      summary: `${policy.stableKey} version ${policy.version} retired.`,
      metadata: { reason: input.reason },
    });
    return updated;
  });
}

export async function recordSystemSimulationAudit(
  tx: Transaction,
  agencyId: string,
  userId: string,
  runId: string,
) {
  const correlation = createCorrelationIds();
  await tx.auditEvent.create({
    data: {
      agencyId,
      actorUserId: userId,
      actorType: ActorType.SYSTEM,
      eventType: AuditEventType.SIMULATION_RUN_COMPLETED,
      entityType: "SimulationRun",
      entityId: runId,
      summary: "Deterministic local provider simulation run completed.",
      ...correlation,
      metadata: asJson(
        sanitizeBusinessAuditMetadata({
          externalCallsMade: false,
          externalCrmWrites: false,
          aiModelContacted: false,
        }),
      ),
      occurredAt: new Date(),
    },
  });
}
