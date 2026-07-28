import type {
  AvaPolicyCategory,
  ConversationState,
} from "@/generated/prisma/client";

export type PolicySnapshot = {
  stableKey: string;
  version: number;
  category: AvaPolicyCategory;
  enabled: boolean;
  configuration: Record<string, unknown>;
};

export type PolicyValidation = {
  missingRequiredConfiguration: string[];
  conflicts: string[];
  warnings: string[];
};

export type PolicyImpact = PolicyValidation & {
  affectedConversationStates: ConversationState[];
  affectedObjections: string[];
  affectedTransferRules: string[];
  affectedCallbackRules: string[];
  affectedSimulations: string[];
};

export const POLICY_CATEGORY_IMPACT: Record<
  AvaPolicyCategory,
  {
    states: ConversationState[];
    simulations: string[];
  }
> = {
  IDENTITY: {
    states: ["GREETING"],
    simulations: ["all"],
  },
  GREETING: {
    states: ["GREETING"],
    simulations: ["all"],
  },
  CONVERSATION: {
    states: ["GREETING", "AUTO_INTAKE", "HOME_INTAKE"],
    simulations: ["hostile-customer", "suspected-fake-information"],
  },
  VERIFICATION: {
    states: ["PRODUCT_CONFIRMATION", "CONSENT_REVIEW"],
    simulations: ["missing-intake-transfer"],
  },
  DISCOVERY: {
    states: ["AUTO_INTAKE", "HOME_INTAKE"],
    simulations: ["missing-intake-transfer", "business-owner"],
  },
  OBJECTION_HANDLING: {
    states: ["AUTO_INTAKE", "HOME_INTAKE", "CALLBACK_SCHEDULED"],
    simulations: [
      "busy-callback",
      "already-insured",
      "remove-me",
      "bundle-two-declines",
    ],
  },
  CROSS_SELL: {
    states: ["BUNDLE_DISCUSSION"],
    simulations: [
      "bundle-two-declines",
      "employer-life-coverage",
      "business-owner",
    ],
  },
  CALLBACK: {
    states: ["CALLBACK_SCHEDULED"],
    simulations: ["agency-no-answer", "busy-callback"],
  },
  TRANSFER: {
    states: ["HUMAN_TRANSFER"],
    simulations: [
      "quote-ready-auto-transfer",
      "missing-intake-transfer",
      "licensed-question-transfer",
      "agency-no-answer",
    ],
  },
  ESCALATION: {
    states: ["HUMAN_TRANSFER", "CLOSED"],
    simulations: [
      "licensed-question-transfer",
      "hostile-customer",
      "suspected-fake-information",
    ],
  },
  COMPLIANCE: {
    states: ["CONSENT_REVIEW", "DO_NOT_CONTACT"],
    simulations: ["remove-me", "hostile-customer"],
  },
  CLOSING: {
    states: ["COMPLETED", "CLOSED"],
    simulations: ["all"],
  },
  CRM_NOTES: {
    states: ["COMPLETED", "HUMAN_TRANSFER"],
    simulations: ["already-insured", "business-owner"],
  },
  SUCCESS_MEASUREMENT: {
    states: ["COMPLETED"],
    simulations: ["all"],
  },
};
