import type {
  ClassificationResult,
  ConsentEvaluation,
  DecisionEngineInput,
  MissingInformationItem,
  ReadinessResult,
} from "@/lib/decision-engine/types";

export function calculateReadiness(
  input: DecisionEngineInput,
  classification: ClassificationResult,
  consent: ConsentEvaluation,
  missing: MissingInformationItem[],
): ReadinessResult {
  const breakdown: ReadinessResult["scoringBreakdown"] = [
    {
      key: "base",
      points: 100,
      explanation: "Deterministic readiness starts at 100.",
    },
  ];
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (
    classification.classifiedLeadType === "UNKNOWN" ||
    classification.classifiedLeadType === "CONFLICTING"
  ) {
    breakdown.push({
      key: "product_classification",
      points: -35,
      explanation: "Product type is unknown or conflicting.",
    });
    blockers.push("Requested product must be confirmed.");
  } else if (classification.confidence === "LOW") {
    breakdown.push({
      key: "classification_confidence",
      points: -15,
      explanation: "Product classification confidence is low.",
    });
    warnings.push("Confirm the product classification with the customer.");
  }

  if (consent.effectiveConsentState !== "GRANTED") {
    const points = consent.effectiveConsentState === "UNKNOWN" ? -25 : -60;
    breakdown.push({
      key: "consent",
      points,
      explanation: `Effective consent is ${consent.effectiveConsentState}.`,
    });
    blockers.push(
      consent.effectiveConsentState === "UNKNOWN"
        ? "Consent must be confirmed before planned contact."
        : `Effective consent is ${consent.effectiveConsentState.toLowerCase()}.`,
    );
  }

  if (!input.contacts.length) {
    breakdown.push({
      key: "contact_route",
      points: -20,
      explanation: "No contact route is recorded.",
    });
    blockers.push("A contact route is required.");
  }

  const requiredMissing = missing.filter((item) => item.required).length;
  const missingPenalty = Math.min(35, requiredMissing * 5);
  if (missingPenalty) {
    breakdown.push({
      key: "missing_intake",
      points: -missingPenalty,
      explanation: `${requiredMissing} required intake item(s) remain unresolved.`,
    });
    warnings.push(`${requiredMissing} required intake item(s) are incomplete.`);
  }

  if (input.lead.archivedAt) {
    breakdown.push({
      key: "archived",
      points: -50,
      explanation: "The lead is archived.",
    });
    blockers.push("The lead must be restored before contact.");
  }
  if (input.lead.status === "DO_NOT_CONTACT") {
    breakdown.push({
      key: "do_not_contact",
      points: -100,
      explanation: "Lead status is Do Not Contact.",
    });
    blockers.push("Lead status prohibits contact under internal FICOS policy.");
  }

  const score = Math.max(
    0,
    Math.min(
      100,
      breakdown.reduce((total, entry) => total + entry.points, 0),
    ),
  );
  const hardBlocked =
    input.lead.status === "DO_NOT_CONTACT" ||
    Boolean(input.lead.archivedAt) ||
    consent.effectiveConsentState === "DENIED" ||
    consent.effectiveConsentState === "REVOKED";
  const humanReview = classification.classifiedLeadType === "CONFLICTING";
  const status: ReadinessResult["status"] = hardBlocked
    ? "BLOCKED"
    : humanReview
      ? "HUMAN_REVIEW"
      : score >= 75 && !blockers.length
        ? "READY"
        : "CONDITIONAL";

  return {
    status,
    score,
    blockingIssues: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    contactMayProceed:
      consent.effectiveConsentState === "GRANTED" &&
      consent.contactMethodsCurrentlySupported.length > 0 &&
      !hardBlocked &&
      classification.classifiedLeadType !== "CONFLICTING" &&
      classification.classifiedLeadType !== "UNKNOWN",
    humanReviewRecommended: humanReview || hardBlocked,
    scoringBreakdown: breakdown,
  };
}
