import type { AvaPolicyCategory } from "@/generated/prisma/client";
import {
  POLICY_CATEGORY_IMPACT,
  type PolicyImpact,
  type PolicySnapshot,
} from "@/lib/policies/policy-types";

const REQUIRED_KEYS: Partial<Record<AvaPolicyCategory, string[]>> = {
  IDENTITY: ["introduction", "mayClaimHuman", "directAiQuestion"],
  GREETING: ["openingIntent"],
  CONVERSATION: [
    "targetMaximumCallMinutes",
    "intentionalInterruptionAllowed",
    "negativeSentimentStops",
  ],
  VERIFICATION: ["principle"],
  OBJECTION_HANDLING: ["maximumRecoveryAttempts"],
  CROSS_SELL: ["bundle", "lifeDiscovery"],
  CALLBACK: ["maximumSpecificTimeAttempts"],
  TRANSFER: [
    "immediateTransferConditions",
    "warmIntroduction",
    "waitForAgentAcknowledgment",
  ],
  COMPLIANCE: ["prohibitedLanguage"],
};

export function analyzePolicyImpact(
  proposed: PolicySnapshot,
  activePolicies: readonly PolicySnapshot[],
): PolicyImpact {
  const config = proposed.configuration;
  const required = REQUIRED_KEYS[proposed.category] ?? [];
  const missingRequiredConfiguration = required.filter(
    (key) => config[key] === undefined || config[key] === null,
  );
  const activeForKey = activePolicies.filter(
    (policy) => policy.stableKey === proposed.stableKey,
  );
  const conflicts: string[] = [];
  if (activeForKey.length > 1) {
    conflicts.push("More than one active version exists for this policy key.");
  }
  if (!proposed.enabled) {
    conflicts.push("The proposed policy is disabled.");
  }

  const warnings: string[] = [];
  if (proposed.category === "IDENTITY" && config.mayClaimHuman !== false) {
    conflicts.push(
      "Identity policy must prohibit Ava from claiming to be human.",
    );
  }
  if (
    proposed.category === "OBJECTION_HANDLING" &&
    config.maximumRecoveryAttempts !== 3
  ) {
    warnings.push(
      "The proposed objection limit differs from the approved three-attempt rule.",
    );
  }

  const mapping = POLICY_CATEGORY_IMPACT[proposed.category];
  const objectionRules = Array.isArray(config.objections)
    ? config.objections
        .filter((value): value is { key: string } =>
          Boolean(
            value &&
            typeof value === "object" &&
            "key" in value &&
            typeof value.key === "string",
          ),
        )
        .map((value) => value.key)
    : [];

  return {
    missingRequiredConfiguration,
    conflicts,
    warnings,
    affectedConversationStates: mapping.states,
    affectedObjections: objectionRules,
    affectedTransferRules:
      proposed.category === "TRANSFER" ? Object.keys(config) : [],
    affectedCallbackRules:
      proposed.category === "CALLBACK" ? Object.keys(config) : [],
    affectedSimulations: mapping.simulations,
  };
}
