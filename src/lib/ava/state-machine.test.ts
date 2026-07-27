import { describe, expect, it } from "vitest";
import {
  ConversationState,
  ExecutionQueueStatus,
  OperatingPolicyStatus,
} from "@/generated/prisma/client";
import {
  allowedConversationTransitions,
  requireConversationTransition,
  requireExecutionQueueTransition,
  type TransitionRuleInput,
} from "@/lib/ava/state-machine";
import { InvalidTransitionError } from "@/lib/commands/errors";

function rule(
  overrides: Partial<TransitionRuleInput> = {},
): TransitionRuleInput {
  return {
    stableKey: "conversation.new.awaiting_contact",
    version: 1,
    fromState: ConversationState.NEW,
    toState: ConversationState.AWAITING_CONTACT,
    enabled: true,
    effectiveDate: new Date("2026-01-01T00:00:00.000Z"),
    status: OperatingPolicyStatus.ACTIVE,
    ...overrides,
  };
}

describe("conversation state machine", () => {
  it("returns enabled, active, and effective transitions", () => {
    const result = allowedConversationTransitions(
      ConversationState.NEW,
      [
        rule(),
        rule({
          stableKey: "conversation.new.closed",
          toState: ConversationState.CLOSED,
          enabled: false,
        }),
        rule({
          stableKey: "conversation.new.future",
          toState: ConversationState.DO_NOT_CONTACT,
          effectiveDate: new Date("2027-01-01T00:00:00.000Z"),
        }),
      ],
      new Date("2026-07-26T00:00:00.000Z"),
    );

    expect(result.map((item) => item.toState)).toEqual([
      ConversationState.AWAITING_CONTACT,
    ]);
  });

  it("selects the newest active version for a stable key", () => {
    const result = allowedConversationTransitions(
      ConversationState.NEW,
      [rule(), rule({ version: 2 })],
      new Date("2026-07-26T00:00:00.000Z"),
    );

    expect(result).toHaveLength(1);
    expect(result[0]?.version).toBe(2);
  });

  it("rejects a conversation transition not present in the registry", () => {
    expect(() =>
      requireConversationTransition(
        ConversationState.NEW,
        ConversationState.COMPLETED,
        [rule()],
      ),
    ).toThrow(InvalidTransitionError);
  });
});

describe("local execution queue state machine", () => {
  it("accepts the explicit approval lifecycle", () => {
    expect(() =>
      requireExecutionQueueTransition(
        ExecutionQueueStatus.QUEUED,
        ExecutionQueueStatus.APPROVED,
      ),
    ).not.toThrow();
    expect(() =>
      requireExecutionQueueTransition(
        ExecutionQueueStatus.FAILED,
        ExecutionQueueStatus.RETRY_PENDING,
      ),
    ).not.toThrow();
  });

  it("prevents skipping queue states and terminal-state changes", () => {
    expect(() =>
      requireExecutionQueueTransition(
        ExecutionQueueStatus.QUEUED,
        ExecutionQueueStatus.COMPLETED,
      ),
    ).toThrow(InvalidTransitionError);
    expect(() =>
      requireExecutionQueueTransition(
        ExecutionQueueStatus.COMPLETED,
        ExecutionQueueStatus.RETRY_PENDING,
      ),
    ).toThrow(InvalidTransitionError);
  });
});
