export type ObjectionEvaluationInput = {
  objectionKey: string;
  priorAttempts: number;
  maximumAttempts: number;
};

export function evaluateObjectionAttempt(input: ObjectionEvaluationInput) {
  const nextAttempt = input.priorAttempts + 1;
  return {
    nextAttempt,
    mayContinue: nextAttempt < input.maximumAttempts,
    limitReached: nextAttempt >= input.maximumAttempts,
  };
}

export function evaluateBundleDecline(priorDeclines: number, maximum = 2) {
  const declines = priorDeclines + 1;
  return {
    declines,
    mayContinueBundleDiscussion: declines < maximum,
    stopBundleDiscussion: declines >= maximum,
  };
}

export function evaluateCallbackTimeRequest(
  priorAttempts: number,
  maximum = 3,
) {
  const attempts = priorAttempts + 1;
  return {
    attempts,
    mayAskAgain: attempts < maximum,
    limitReached: attempts >= maximum,
  };
}

export function evaluateEscalation(input: {
  asksLicensedQuestion: boolean;
  quoteReady: boolean;
  agreesToLicensedProducer: boolean;
  asksForLicensedAgent: boolean;
  suspectedFraudOrFake: boolean;
}) {
  if (input.suspectedFraudOrFake) {
    return {
      transferImmediately: false,
      needsHumanReview: true,
      reason: "Suspected fake or fraudulent information requires review.",
    };
  }
  const transferImmediately =
    input.asksLicensedQuestion ||
    input.quoteReady ||
    input.agreesToLicensedProducer ||
    input.asksForLicensedAgent;
  return {
    transferImmediately,
    needsHumanReview: false,
    reason: transferImmediately
      ? "An approved immediate-transfer condition is present."
      : "No immediate-transfer condition is present.",
  };
}
