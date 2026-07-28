import type {
  ConversationState,
  ExecutionQueueStatus,
  OperatingPolicyStatus,
} from "@/generated/prisma/client";
import { InvalidTransitionError } from "@/lib/commands/errors";

export type TransitionRuleInput = {
  stableKey: string;
  version: number;
  fromState: ConversationState;
  toState: ConversationState;
  enabled: boolean;
  effectiveDate: Date | null;
  status: OperatingPolicyStatus;
};

export function allowedConversationTransitions(
  currentState: ConversationState,
  rules: readonly TransitionRuleInput[],
  effectiveAt = new Date(),
) {
  const candidates = rules.filter(
    (rule) =>
      rule.enabled &&
      rule.status === "ACTIVE" &&
      rule.fromState === currentState &&
      (!rule.effectiveDate || rule.effectiveDate <= effectiveAt),
  );
  const newestByKey = new Map<string, TransitionRuleInput>();
  for (const rule of candidates) {
    const existing = newestByKey.get(rule.stableKey);
    if (!existing || rule.version > existing.version) {
      newestByKey.set(rule.stableKey, rule);
    }
  }
  return [...newestByKey.values()].toSorted(
    (left, right) =>
      left.toState.localeCompare(right.toState) ||
      left.stableKey.localeCompare(right.stableKey),
  );
}

export function requireConversationTransition(
  currentState: ConversationState,
  requestedState: ConversationState,
  rules: readonly TransitionRuleInput[],
  effectiveAt = new Date(),
) {
  const rule = allowedConversationTransitions(
    currentState,
    rules,
    effectiveAt,
  ).find((candidate) => candidate.toState === requestedState);
  if (!rule) {
    throw new InvalidTransitionError(
      `Transition from ${currentState} to ${requestedState} is not enabled.`,
    );
  }
  return rule;
}

export const EXECUTION_QUEUE_TRANSITIONS = {
  REVIEW_REQUIRED: ["QUEUED", "REJECTED", "CANCELLED", "ON_HOLD"],
  QUEUED: ["APPROVED", "REJECTED", "CANCELLED", "ON_HOLD"],
  APPROVED: ["EXECUTING", "CANCELLED", "ON_HOLD"],
  EXECUTING: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: ["RETRY_PENDING", "CANCELLED", "ON_HOLD"],
  REJECTED: [],
  ON_HOLD: [
    "REVIEW_REQUIRED",
    "QUEUED",
    "APPROVED",
    "FAILED",
    "RETRY_PENDING",
    "CANCELLED",
  ],
  CANCELLED: [],
  RETRY_PENDING: ["QUEUED", "CANCELLED", "ON_HOLD"],
} as const satisfies Record<
  ExecutionQueueStatus,
  readonly ExecutionQueueStatus[]
>;

export function requireExecutionQueueTransition(
  current: ExecutionQueueStatus,
  requested: ExecutionQueueStatus,
) {
  const allowed = EXECUTION_QUEUE_TRANSITIONS[current] as readonly string[];
  if (!allowed.includes(requested)) {
    throw new InvalidTransitionError(
      `Queue transition from ${current} to ${requested} is not allowed.`,
    );
  }
}
