import { planAgencyZoomCommands } from "@/lib/decision-engine/agencyzoom-planner";
import { classifyLead } from "@/lib/decision-engine/classifier";
import { evaluateConsent } from "@/lib/decision-engine/consent";
import {
  buildQuestionPlan,
  identifyMissingInformation,
} from "@/lib/decision-engine/questions";
import { calculateReadiness } from "@/lib/decision-engine/readiness";
import {
  DECISION_ENGINE_VERSION,
  PROMPT_SET_VERSION,
  TEXAS_RULES_VERSION,
} from "@/lib/decision-engine/texas-rules";
import type {
  CallFlowStep,
  DecisionEngineInput,
  DecisionEngineOutput,
  RecommendedNextAction,
} from "@/lib/decision-engine/types";

function recommendNextAction(
  input: DecisionEngineInput,
  output: Pick<
    DecisionEngineOutput,
    "classification" | "consent" | "missingInformation" | "readiness"
  >,
): RecommendedNextAction {
  const { classification, consent, missingInformation, readiness } = output;
  if (
    input.lead.status === "DO_NOT_CONTACT" ||
    consent.effectiveConsentState === "DENIED" ||
    consent.effectiveConsentState === "REVOKED" ||
    input.lead.archivedAt
  ) {
    return {
      action: "DO_NOT_CONTACT",
      label: "Do not contact",
      reason:
        "Lead status, archive state, or effective consent blocks planned contact under internal FICOS policy.",
      blockingConditions: readiness.blockingIssues,
    };
  }
  if (classification.classifiedLeadType === "CONFLICTING") {
    return {
      action: "NEEDS_HUMAN_REVIEW",
      label: "Needs human review",
      reason: classification.reason,
      blockingConditions: readiness.blockingIssues,
    };
  }
  if (classification.classifiedLeadType === "UNKNOWN") {
    return {
      action: "CONFIRM_LEAD_TYPE",
      label: "Confirm lead type",
      reason: classification.reason,
      blockingConditions: readiness.blockingIssues,
    };
  }
  if (consent.effectiveConsentState !== "GRANTED") {
    return {
      action: "CONFIRM_CONSENT",
      label: "Confirm consent",
      reason:
        "No contact method currently has effective granted consent; contact information alone is not permission.",
      blockingConditions: readiness.blockingIssues,
    };
  }
  if (input.lead.nextCallbackAt) {
    return {
      action: "SCHEDULE_CALLBACK",
      label: "Schedule callback",
      reason:
        "A callback time is already recorded and should be honored as an operational task.",
      blockingConditions: [],
    };
  }

  const autoMissing = missingInformation.some(
    (item) => item.productContext === "AUTO" && item.required,
  );
  const homeMissing = missingInformation.some(
    (item) => item.productContext === "HOME" && item.required,
  );
  if (autoMissing && homeMissing) {
    return {
      action: "COMPLETE_BUNDLED_INTAKE",
      label: "Complete bundled intake",
      reason: "Required auto and home intake information remains incomplete.",
      blockingConditions: [],
    };
  }
  if (autoMissing) {
    return {
      action: "COMPLETE_AUTO_INTAKE",
      label: "Complete auto intake",
      reason: "Required auto intake information remains incomplete.",
      blockingConditions: [],
    };
  }
  if (homeMissing) {
    return {
      action: "COMPLETE_HOME_INTAKE",
      label: "Complete home intake",
      reason: "Required home intake information remains incomplete.",
      blockingConditions: [],
    };
  }
  if (readiness.score >= 85) {
    return {
      action: "PREPARE_FOR_QUOTE",
      label: "Prepare for quote",
      reason:
        "The deterministic readiness score meets the internal quote-readiness threshold with no required intake gaps.",
      blockingConditions: [],
    };
  }
  return {
    action: "READY_FOR_PLANNED_CONTACT",
    label: "Ready for planned contact",
    reason:
      "Classification and consent support a planned agency contact, with remaining warnings disclosed.",
    blockingConditions: readiness.blockingIssues,
  };
}

function productRecommendation(
  classified: DecisionEngineOutput["classification"]["classifiedLeadType"],
): DecisionEngineOutput["productRecommendations"]["primary"] {
  switch (classified) {
    case "AUTO":
      return "AUTO";
    case "HOME":
      return "HOME";
    case "AUTO_HOME":
      return "AUTO_HOME_BUNDLE";
    case "CONFLICTING":
      return "HUMAN_REVIEW";
    default:
      return "INSUFFICIENT_INFORMATION";
  }
}

function buildCallFlow(
  output: Pick<
    DecisionEngineOutput,
    "classification" | "consent" | "questions" | "bundleOpportunity"
  >,
): CallFlowStep[] {
  const questionKeys = output.questions.map((question) => question.key);
  const intakeQuestions = output.questions.filter(
    (question) =>
      question.productContext === "AUTO" || question.productContext === "HOME",
  );
  const priorityKeys = intakeQuestions
    .filter((question) => question.required)
    .slice(0, 5)
    .map((question) => question.key);
  const secondaryKeys = intakeQuestions
    .filter((question) => !priorityKeys.includes(question.key))
    .map((question) => question.key);

  return [
    {
      key: "opening_context",
      label: "Opening context",
      purpose:
        "Identify Ava as an AI assistant acting on behalf of the agency; never claim to be human.",
      questionKeys: [],
      promptAssetKey: "greeting.tx.dev",
      disposition: "REQUIRED",
    },
    {
      key: "product_confirmation",
      label: "Product confirmation",
      purpose: "Resolve unknown or conflicting product evidence first.",
      questionKeys: questionKeys.filter(
        (key) => key === "product.identification",
      ),
      promptAssetKey: "product-identification.tx.dev",
      disposition: output.classification.customerConfirmationRequired
        ? "REQUIRED"
        : "CONDITIONAL",
    },
    {
      key: "consent_confirmation",
      label: "Consent confirmation",
      purpose:
        "Confirm consent when the append-only history does not support a contact method.",
      questionKeys: questionKeys.filter(
        (key) => key === "consent.confirmation",
      ),
      promptAssetKey: "consent-confirmation.tx.dev",
      disposition: output.consent.confirmationRequired
        ? "REQUIRED"
        : "CONDITIONAL",
    },
    {
      key: "priority_intake",
      label: "Priority intake questions",
      purpose: "Collect required missing information before optional details.",
      questionKeys: priorityKeys,
      promptAssetKey:
        output.classification.classifiedLeadType === "HOME"
          ? "home-intake.tx.dev"
          : "auto-intake.tx.dev",
      disposition: priorityKeys.length ? "REQUIRED" : "CONDITIONAL",
    },
    {
      key: "secondary_intake",
      label: "Secondary intake questions",
      purpose: "Collect remaining non-blocking information.",
      questionKeys: secondaryKeys,
      promptAssetKey: null,
      disposition: secondaryKeys.length ? "OPTIONAL" : "CONDITIONAL",
    },
    {
      key: "quote_readiness_checkpoint",
      label: "Quote-readiness checkpoint",
      purpose:
        "Summarize collected information without quoting, underwriting, or promising coverage.",
      questionKeys: [],
      promptAssetKey: "transfer-summary.tx.dev",
      disposition: "REQUIRED",
    },
    {
      key: "bundle_discussion",
      label: "Bundle discussion",
      purpose:
        "Offer licensed-agency review of both products without pricing or eligibility promises.",
      questionKeys: questionKeys.filter((key) => key === "bundle.discussion"),
      promptAssetKey: "bundle-discussion.tx.dev",
      disposition: output.bundleOpportunity.exists ? "CONDITIONAL" : "OPTIONAL",
    },
    {
      key: "callback_or_transfer",
      label: "Callback or transfer recommendation",
      purpose:
        "Route the deterministic next action to agency staff or a scheduled follow-up.",
      questionKeys: [],
      promptAssetKey: "callback.tx.dev",
      disposition: "CONDITIONAL",
    },
    {
      key: "closing_action",
      label: "Closing action",
      purpose:
        "Confirm the next operational step and avoid implying that any external action occurred.",
      questionKeys: [],
      promptAssetKey: "call-closing.tx.dev",
      disposition: "REQUIRED",
    },
  ];
}

export function generateDecisionPlan(
  input: DecisionEngineInput,
): DecisionEngineOutput {
  const classification = classifyLead(input);
  const consent = evaluateConsent(input);
  const missingInformation = identifyMissingInformation(input, classification);
  const questions = buildQuestionPlan(
    classification,
    consent,
    missingInformation,
  );
  const readiness = calculateReadiness(
    input,
    classification,
    consent,
    missingInformation,
  );
  const bundleOpportunity = {
    exists: classification.classifiedLeadType === "AUTO_HOME",
    reason:
      classification.classifiedLeadType === "AUTO_HOME"
        ? "Deterministic structured evidence supports both auto and home; licensed agency review may discuss a bundle."
        : "Both product contexts are not currently supported by sufficient evidence.",
  };
  const primary = productRecommendation(classification.classifiedLeadType);
  const nextAction = recommendNextAction(input, {
    classification,
    consent,
    missingInformation,
    readiness,
  });
  const agencyZoomCommands = planAgencyZoomCommands(
    input,
    nextAction,
    readiness,
  );
  const baseOutput = {
    classification,
    consent,
    questions,
    bundleOpportunity,
  };
  const callFlow = buildCallFlow(baseOutput);
  const promptReferences = [
    ...new Set(
      callFlow
        .map((step) => step.promptAssetKey)
        .filter((key): key is string => Boolean(key)),
    ),
  ].map((stableKey) => ({ stableKey, version: 1 }));

  return {
    engineVersion: DECISION_ENGINE_VERSION,
    texasRulesVersion: TEXAS_RULES_VERSION,
    promptSetVersion: PROMPT_SET_VERSION,
    leadIdentity: {
      leadId: input.lead.id,
      agencyId: input.lead.agencyId,
      classifiedLeadType: classification.classifiedLeadType,
      classificationConfidence: classification.confidence,
      classificationEvidence: [
        ...classification.supportingSignals,
        ...classification.conflictingSignals,
      ],
      source: input.agencyZoom?.source ?? input.lead.source ?? null,
      vendor: input.agencyZoom?.vendorName ?? null,
    },
    classification,
    readiness,
    consent,
    missingInformation,
    questions,
    productRecommendations: {
      primary,
      reasons: [classification.reason, bundleOpportunity.reason],
      prohibitedPromises: [
        "No carrier eligibility decision",
        "No pricing or quote",
        "No underwriting conclusion",
        "No coverage or binding promise",
      ],
    },
    bundleOpportunity,
    callFlow,
    agencyZoomCommands,
    nextAction,
    promptReferences,
  };
}
