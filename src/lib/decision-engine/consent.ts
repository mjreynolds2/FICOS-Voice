import type {
  ConsentEvaluation,
  DecisionConsentRecord,
  DecisionEngineInput,
} from "@/lib/decision-engine/types";

const METHODS = ["PHONE", "EMAIL", "SMS"] as const;

function hasRoute(
  input: DecisionEngineInput,
  method: (typeof METHODS)[number],
): boolean {
  if (method === "SMS") {
    return input.contacts.some((contact) => contact.method === "PHONE");
  }
  return input.contacts.some((contact) => contact.method === method);
}

function latestByMethod(
  records: DecisionConsentRecord[],
  method: (typeof METHODS)[number],
) {
  return records
    .filter((record) => record.method === method)
    .toSorted(
      (left, right) =>
        new Date(right.capturedAt).getTime() -
        new Date(left.capturedAt).getTime(),
    )[0];
}

export function evaluateConsent(input: DecisionEngineInput): ConsentEvaluation {
  const methodStates = METHODS.map((method) => {
    const latest = latestByMethod(input.consentRecords, method);
    return {
      method,
      state: latest?.status ?? ("UNKNOWN" as const),
      hasContactRoute: hasRoute(input, method),
      latestRecordId: latest?.id ?? null,
    };
  });
  const supported = methodStates
    .filter((method) => method.hasContactRoute && method.state === "GRANTED")
    .map((method) => method.method);
  const relevant = input.consentRecords
    .filter((record) => hasRoute(input, record.method))
    .toSorted(
      (left, right) =>
        new Date(right.capturedAt).getTime() -
        new Date(left.capturedAt).getTime(),
    );

  let effective: ConsentEvaluation["effectiveConsentState"] = "UNKNOWN";
  if (supported.length) effective = "GRANTED";
  else if (methodStates.some((method) => method.state === "REVOKED"))
    effective = "REVOKED";
  else if (methodStates.some((method) => method.state === "DENIED"))
    effective = "DENIED";

  const blockingIssues: string[] = [];
  for (const method of methodStates) {
    if (!method.hasContactRoute) continue;
    if (method.state === "REVOKED")
      blockingIssues.push(`${method.method} consent was revoked.`);
    if (method.state === "DENIED")
      blockingIssues.push(`${method.method} consent was denied.`);
    if (method.state === "UNKNOWN")
      blockingIssues.push(`${method.method} consent is unknown.`);
  }
  if (!input.contacts.length)
    blockingIssues.push("No contact route is recorded for the lead.");

  return {
    effectiveConsentState: effective,
    mostRecentRelevantConsentRecord: relevant[0] ?? null,
    contactMethodsCurrentlySupported: supported,
    blockingIssues,
    confirmationRequired: effective !== "GRANTED",
    recommendedConsentQuestion:
      effective === "GRANTED"
        ? null
        : "Before continuing, may the agency contact you about this insurance request using this method?",
    methodStates,
  };
}
