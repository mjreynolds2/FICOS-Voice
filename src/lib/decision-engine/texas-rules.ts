export const DECISION_ENGINE_VERSION = "TX-DECISION-2026.07.1";
export const TEXAS_RULES_VERSION = "TX-RULES-2026.07.1";
export const PROMPT_SET_VERSION = "TX-PROMPTS-DEV-1";

export type TexasRule = {
  key: string;
  version: string;
  description: string;
  category:
    | "CLASSIFICATION"
    | "READINESS"
    | "CONSENT"
    | "QUESTIONS"
    | "CALLBACK"
    | "DUPLICATE"
    | "BUNDLE"
    | "AGENCY_ZOOM"
    | "HUMAN_REVIEW";
  enabled: boolean;
  configuration: Record<string, unknown>;
  effectiveDate: string;
  rationale: string;
  authority:
    | "INTERNAL_BUSINESS_POLICY"
    | "TECHNICAL_REQUIREMENT"
    | "EXTERNALLY_VERIFIED_COMPLIANCE_REQUIREMENT";
};

export const TEXAS_RULES: readonly TexasRule[] = [
  {
    key: "tx.classification.signal-weights",
    version: TEXAS_RULES_VERSION,
    description:
      "Prioritize explicit and structured product evidence over source text and filenames.",
    category: "CLASSIFICATION",
    enabled: true,
    configuration: {
      explicitProduct: 100,
      rawExternalProduct: 85,
      pipeline: 70,
      structuredRecord: 70,
      sourceText: 25,
      filename: 10,
      minimumDecisiveScore: 60,
    },
    effectiveDate: "2026-07-26",
    rationale:
      "Internal FICOS policy designed to avoid silent product guesses during Texas intake.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.readiness.transparent-score",
    version: TEXAS_RULES_VERSION,
    description:
      "Start at 100 and subtract documented penalties for classification, consent, contact, and missing required intake.",
    category: "READINESS",
    enabled: true,
    configuration: {
      readyThreshold: 75,
      quoteReadyThreshold: 85,
      transferReadyThreshold: 80,
      unknownProductPenalty: 35,
      missingConsentPenalty: 25,
      missingContactPenalty: 20,
      perMissingRequiredFieldPenalty: 5,
      missingFieldPenaltyCap: 35,
    },
    effectiveDate: "2026-07-26",
    rationale:
      "Internal FICOS operational score; it is deterministic and is not an underwriting or legal conclusion.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.consent.append-only-effective-state",
    version: TEXAS_RULES_VERSION,
    description:
      "Use the latest append-only record for each method and never infer permission from contact data.",
    category: "CONSENT",
    enabled: true,
    configuration: {
      grantedAllowsMethod: true,
      unknownRequiresConfirmation: true,
      deniedBlocksMethod: true,
      revokedBlocksMethod: true,
    },
    effectiveDate: "2026-07-26",
    rationale:
      "Internal FICOS safety policy based on explicit consent history.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.questions.missing-first",
    version: TEXAS_RULES_VERSION,
    description:
      "Ask product and consent blockers before missing required product details, and skip known answers.",
    category: "QUESTIONS",
    enabled: true,
    configuration: {
      productIdentificationPriority: 1,
      consentPriority: 5,
      requiredIntakePriorityStart: 10,
      knownAnswersSkipped: true,
    },
    effectiveDate: "2026-07-26",
    rationale: "Internal FICOS call-planning policy.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.callback.honor-scheduled-time",
    version: TEXAS_RULES_VERSION,
    description:
      "Treat a future callback as an operational scheduling recommendation, not permission to contact.",
    category: "CALLBACK",
    enabled: true,
    configuration: { preserveExistingCallback: true },
    effectiveDate: "2026-07-26",
    rationale: "Internal FICOS workflow policy.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.duplicate.human-review",
    version: TEXAS_RULES_VERSION,
    description:
      "Potential duplicates require review before archive or consolidation.",
    category: "DUPLICATE",
    enabled: true,
    configuration: { automaticMerge: false, automaticArchive: false },
    effectiveDate: "2026-07-26",
    rationale: "Internal FICOS data-integrity policy.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.bundle.structured-cross-signal",
    version: TEXAS_RULES_VERSION,
    description:
      "Recommend a bundle discussion only when both auto and home evidence are present.",
    category: "BUNDLE",
    enabled: true,
    configuration: { requireAutoEvidence: true, requireHomeEvidence: true },
    effectiveDate: "2026-07-26",
    rationale:
      "Internal FICOS sales workflow; it makes no pricing, eligibility, or coverage promise.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.agencyzoom.stage-recommendations",
    version: TEXAS_RULES_VERSION,
    description:
      "Map deterministic next actions to future AgencyZoom stage recommendations.",
    category: "AGENCY_ZOOM",
    enabled: true,
    configuration: {
      PREPARE_FOR_QUOTE: "Quote Ready",
      NEEDS_HUMAN_REVIEW: "Needs Review",
      CONFIRM_CONSENT: "Consent Review",
      COMPLETE_AUTO_INTAKE: "Intake",
      COMPLETE_HOME_INTAKE: "Intake",
      COMPLETE_BUNDLED_INTAKE: "Intake",
    },
    effectiveDate: "2026-07-26",
    rationale:
      "Internal mapping proposal only; Milestone 3 never executes a CRM update.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
  {
    key: "tx.human-review.conflicts",
    version: TEXAS_RULES_VERSION,
    description:
      "Conflicting high-confidence product evidence requires human review.",
    category: "HUMAN_REVIEW",
    enabled: true,
    configuration: { conflictingProductEvidence: true },
    effectiveDate: "2026-07-26",
    rationale: "Internal FICOS ambiguity-handling policy.",
    authority: "INTERNAL_BUSINESS_POLICY",
  },
] as const;

export function getTexasRule(key: string): TexasRule {
  const rule = TEXAS_RULES.find((candidate) => candidate.key === key);
  if (!rule) {
    throw new Error(`Texas rule ${key} is not registered.`);
  }
  return rule;
}
