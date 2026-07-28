import { describe, expect, it } from "vitest";
import {
  evaluateBundleDecline,
  evaluateCallbackTimeRequest,
  evaluateEscalation,
  evaluateObjectionAttempt,
} from "@/lib/operations/policy-evaluators";
import {
  requireCallbackTransition,
  requireHandoffTransition,
} from "@/lib/operations/state-machines";
import { texasLocalDateTimeToUtc } from "@/lib/operations/texas-time";

describe("Texas policy operations", () => {
  it("enforces objection, bundle, and callback attempt limits", () => {
    expect(
      evaluateObjectionAttempt({
        objectionKey: "busy",
        priorAttempts: 2,
        maximumAttempts: 3,
      }),
    ).toMatchObject({ nextAttempt: 3, limitReached: true });
    expect(evaluateBundleDecline(1)).toMatchObject({
      declines: 2,
      stopBundleDiscussion: true,
    });
    expect(evaluateCallbackTimeRequest(2)).toMatchObject({
      attempts: 3,
      limitReached: true,
    });
  });

  it("prioritizes licensed escalation but blocks a suspected fake transfer", () => {
    expect(
      evaluateEscalation({
        asksLicensedQuestion: true,
        quoteReady: false,
        agreesToLicensedProducer: false,
        asksForLicensedAgent: false,
        suspectedFraudOrFake: false,
      }),
    ).toMatchObject({ transferImmediately: true, needsHumanReview: false });
    expect(
      evaluateEscalation({
        asksLicensedQuestion: true,
        quoteReady: true,
        agreesToLicensedProducer: true,
        asksForLicensedAgent: true,
        suspectedFraudOrFake: true,
      }),
    ).toMatchObject({ transferImmediately: false, needsHumanReview: true });
  });

  it("prevents invalid callback and handoff transitions", () => {
    expect(() => requireHandoffTransition("PREPARED", "COMPLETED")).toThrow();
    expect(() => requireCallbackTransition("SCHEDULED", "COMPLETED")).toThrow();
    expect(() =>
      requireHandoffTransition("DIALING_AGENCY", "NO_ANSWER"),
    ).not.toThrow();
    expect(() => requireCallbackTransition("DUE", "ATTEMPTED")).not.toThrow();
  });

  it("supports both Texas IANA timezones and DST validation", () => {
    expect(
      texasLocalDateTimeToUtc(
        { year: 2026, month: 7, day: 27, hour: 15, minute: 30 },
        "America/Chicago",
      ).toISOString(),
    ).toBe("2026-07-27T20:30:00.000Z");
    expect(
      texasLocalDateTimeToUtc(
        { year: 2026, month: 7, day: 27, hour: 15, minute: 30 },
        "America/Denver",
      ).toISOString(),
    ).toBe("2026-07-27T21:30:00.000Z");
    expect(() =>
      texasLocalDateTimeToUtc(
        { year: 2026, month: 3, day: 8, hour: 2, minute: 30 },
        "America/Chicago",
      ),
    ).toThrow();
  });
});
