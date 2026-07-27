import type {
  AnswerStateValue,
  ClassificationResult,
  ConsentEvaluation,
  DecisionEngineInput,
  DecisionQuestion,
  MissingInformationItem,
} from "@/lib/decision-engine/types";

function unresolvedState(states: AnswerStateValue[]): AnswerStateValue {
  if (states.every((state) => state === "KNOWN")) return "KNOWN";
  return (
    states.find((state) => state === "UNKNOWN") ??
    states.find((state) => state === "SKIPPED") ??
    "NOT_ASKED"
  );
}

function item(
  key: string,
  productContext: MissingInformationItem["productContext"],
  label: string,
  answerState: AnswerStateValue,
  required: boolean,
  reason: string,
  source: string,
): MissingInformationItem | null {
  return answerState === "KNOWN"
    ? null
    : {
        key,
        productContext,
        label,
        answerState,
        required,
        reason,
        source,
      };
}

function autoMissing(input: DecisionEngineInput): MissingInformationItem[] {
  const intake = input.autoIntake;
  if (!intake) {
    return [
      {
        key: "auto.intake",
        productContext: "AUTO",
        label: "Auto intake",
        answerState: "NOT_ASKED",
        required: true,
        reason: "No structured auto intake exists.",
        source: "FICOS auto intake",
      },
    ];
  }

  const results = [
    item(
      "auto.garaging_address",
      "AUTO",
      "Texas garaging address",
      unresolvedState([
        intake.garagingAddressState,
        intake.garagingCityState,
        intake.garagingPostalCodeState,
      ]),
      true,
      "The vehicle garaging location is needed for a complete internal intake.",
      "FICOS auto intake",
    ),
    item(
      "auto.drivers",
      "AUTO",
      "Driver records",
      intake.drivers.length ? "KNOWN" : "NOT_ASKED",
      true,
      "At least one driver record is needed.",
      "FICOS driver records",
    ),
    item(
      "auto.driver_details",
      "AUTO",
      "Driver details",
      intake.drivers.length
        ? unresolvedState(
            intake.drivers.flatMap((driver) => [
              driver.dateOfBirthState,
              driver.licenseStateState,
              driver.licenseNumberState,
            ]),
          )
        : "NOT_ASKED",
      true,
      "Driver identity and license answer states are incomplete.",
      "FICOS driver records",
    ),
    item(
      "auto.vehicles",
      "AUTO",
      "Vehicle records",
      intake.vehicles.length ? "KNOWN" : "NOT_ASKED",
      true,
      "At least one vehicle record is needed.",
      "FICOS vehicle records",
    ),
    item(
      "auto.vehicle_details",
      "AUTO",
      "Vehicle details",
      intake.vehicles.length
        ? unresolvedState(
            intake.vehicles.flatMap((vehicle) => [
              vehicle.yearState,
              vehicle.makeState,
              vehicle.modelState,
              vehicle.vinState,
            ]),
          )
        : "NOT_ASKED",
      true,
      "Vehicle identification answer states are incomplete.",
      "FICOS vehicle records",
    ),
    item(
      "auto.vehicle_ownership",
      "AUTO",
      "Vehicle ownership or financing",
      intake.vehicles.length &&
        intake.vehicles.every((vehicle) => Boolean(vehicle.ownership))
        ? "KNOWN"
        : "NOT_ASKED",
      true,
      "Ownership or financing is part of the current FICOS auto intake.",
      "FICOS vehicle records",
    ),
    item(
      "auto.current_coverage",
      "AUTO",
      "Current or prior coverage",
      unresolvedState([
        intake.currentlyInsuredState,
        ...(intake.currentlyInsured === true
          ? [intake.currentCarrierState]
          : []),
      ]),
      true,
      "Current insurance context is required by internal quote-readiness policy.",
      "FICOS auto intake",
    ),
    item(
      "auto.effective_date",
      "AUTO",
      "Requested effective date",
      intake.desiredEffectiveState,
      true,
      "The requested policy timing is not complete.",
      "FICOS auto intake",
    ),
  ];

  return results.filter(
    (candidate): candidate is MissingInformationItem => candidate !== null,
  );
}

function homeMissing(input: DecisionEngineInput): MissingInformationItem[] {
  const intake = input.homeIntake;
  if (!intake) {
    return [
      {
        key: "home.intake",
        productContext: "HOME",
        label: "Home intake",
        answerState: "NOT_ASKED",
        required: true,
        reason: "No structured home intake exists.",
        source: "FICOS home intake",
      },
    ];
  }

  const results = [
    item(
      "home.property_address",
      "HOME",
      "Texas property address",
      unresolvedState([
        intake.propertyAddressState,
        intake.propertyCityState,
        intake.propertyPostalCodeState,
      ]),
      true,
      "The insured property location is incomplete.",
      "FICOS home intake",
    ),
    item(
      "home.occupancy",
      "HOME",
      "Occupancy or dwelling use",
      intake.dwellingUseState,
      true,
      "Occupancy is part of the current home intake.",
      "FICOS home intake",
    ),
    item(
      "home.ownership",
      "HOME",
      "Property ownership",
      intake.ownershipState,
      true,
      "Property ownership is part of the current home intake.",
      "FICOS home intake",
    ),
    item(
      "home.construction",
      "HOME",
      "Construction details",
      unresolvedState([
        intake.constructionTypeState,
        intake.yearBuiltState,
        intake.squareFeetState,
      ]),
      true,
      "Construction type, year, and size are incomplete.",
      "FICOS home intake",
    ),
    item(
      "home.roof",
      "HOME",
      "Roof information",
      intake.roofYearState,
      true,
      "Roof information is not complete.",
      "FICOS home intake",
    ),
    item(
      "home.current_coverage",
      "HOME",
      "Current or prior coverage",
      unresolvedState([
        intake.currentlyInsuredState,
        ...(intake.currentlyInsured === true
          ? [intake.currentCarrierState]
          : []),
      ]),
      true,
      "Current insurance context is required by internal quote-readiness policy.",
      "FICOS home intake",
    ),
    item(
      "home.effective_date",
      "HOME",
      "Requested effective date",
      intake.desiredEffectiveState,
      true,
      "The requested policy timing is not complete.",
      "FICOS home intake",
    ),
  ];

  return results.filter(
    (candidate): candidate is MissingInformationItem => candidate !== null,
  );
}

export function identifyMissingInformation(
  input: DecisionEngineInput,
  classification: ClassificationResult,
): MissingInformationItem[] {
  const missing: MissingInformationItem[] = [];
  if (!input.lead.firstName || !input.lead.lastName) {
    missing.push({
      key: "general.named_insured",
      productContext: "GENERAL",
      label: "Named insured",
      answerState: "NOT_ASKED",
      required: true,
      reason: "The lead identity is incomplete.",
      source: "FICOS lead profile",
    });
  }
  if (!input.contacts.length) {
    missing.push({
      key: "general.contact_route",
      productContext: "GENERAL",
      label: "Contact information",
      answerState: "NOT_ASKED",
      required: true,
      reason: "No phone or email route is recorded.",
      source: "FICOS contacts",
    });
  }

  if (
    classification.classifiedLeadType === "AUTO" ||
    classification.classifiedLeadType === "AUTO_HOME"
  ) {
    missing.push(...autoMissing(input));
  }
  if (
    classification.classifiedLeadType === "HOME" ||
    classification.classifiedLeadType === "AUTO_HOME"
  ) {
    missing.push(...homeMissing(input));
  }
  return missing;
}

const QUESTION_COPY: Record<
  string,
  { category: string; text: string; priority: number }
> = {
  "general.named_insured": {
    category: "Identity",
    text: "What name should the agency use for the named insured?",
    priority: 10,
  },
  "general.contact_route": {
    category: "Contact",
    text: "What phone number or email address should the agency use?",
    priority: 11,
  },
  "auto.intake": {
    category: "Auto intake",
    text: "May I collect the core details for the auto insurance request?",
    priority: 10,
  },
  "auto.garaging_address": {
    category: "Location",
    text: "What is the Texas address where the vehicles are primarily garaged?",
    priority: 12,
  },
  "auto.drivers": {
    category: "Drivers",
    text: "Who should be included as a driver?",
    priority: 13,
  },
  "auto.driver_details": {
    category: "Drivers",
    text: "What remaining date-of-birth and Texas license details can be provided for each driver?",
    priority: 14,
  },
  "auto.vehicles": {
    category: "Vehicles",
    text: "Which vehicles should be included?",
    priority: 15,
  },
  "auto.vehicle_details": {
    category: "Vehicles",
    text: "What remaining year, make, model, or VIN details can be provided?",
    priority: 16,
  },
  "auto.vehicle_ownership": {
    category: "Vehicles",
    text: "Is each vehicle owned, financed, or leased?",
    priority: 17,
  },
  "auto.current_coverage": {
    category: "Coverage context",
    text: "Is there current auto coverage, and if so, which carrier?",
    priority: 18,
  },
  "auto.effective_date": {
    category: "Timing",
    text: "When should the requested auto coverage begin?",
    priority: 19,
  },
  "home.intake": {
    category: "Home intake",
    text: "May I collect the core details for the home insurance request?",
    priority: 20,
  },
  "home.property_address": {
    category: "Property",
    text: "What is the full Texas property address?",
    priority: 21,
  },
  "home.occupancy": {
    category: "Property",
    text: "How is the property occupied or used?",
    priority: 22,
  },
  "home.ownership": {
    category: "Property",
    text: "Is the property owned, financed, or being purchased?",
    priority: 23,
  },
  "home.construction": {
    category: "Construction",
    text: "What are the construction type, year built, and approximate square footage?",
    priority: 24,
  },
  "home.roof": {
    category: "Construction",
    text: "What is known about the roof age or replacement year?",
    priority: 25,
  },
  "home.current_coverage": {
    category: "Coverage context",
    text: "Is there current home coverage, and if so, which carrier?",
    priority: 26,
  },
  "home.effective_date": {
    category: "Timing",
    text: "When should the requested home coverage begin?",
    priority: 27,
  },
};

export function buildQuestionPlan(
  classification: ClassificationResult,
  consent: ConsentEvaluation,
  missing: MissingInformationItem[],
): DecisionQuestion[] {
  const questions: DecisionQuestion[] = [];
  if (
    classification.classifiedLeadType === "UNKNOWN" ||
    classification.classifiedLeadType === "CONFLICTING"
  ) {
    questions.push({
      key: "product.identification",
      productContext: "GENERAL",
      category: "Product identification",
      text: "Are you looking for auto insurance, home insurance, or both?",
      reason: classification.reason,
      priority: 1,
      required: true,
      canBeSkipped: false,
      askWhen: ["Product classification is unknown or conflicting"],
      dependencies: [],
      answerAlreadyKnown: false,
      currentAnswerState: "UNKNOWN",
      existingAnswerSource: null,
      confirmationRecommended: true,
    });
  }
  if (consent.confirmationRequired) {
    questions.push({
      key: "consent.confirmation",
      productContext: "GENERAL",
      category: "Consent",
      text:
        consent.recommendedConsentQuestion ??
        "May the agency contact you about this insurance request?",
      reason:
        "FICOS does not infer consent from a phone number or email address.",
      priority: 5,
      required: true,
      canBeSkipped: false,
      askWhen: ["No supported contact method has effective granted consent"],
      dependencies: ["A contact route is available"],
      answerAlreadyKnown: false,
      currentAnswerState:
        consent.effectiveConsentState === "UNKNOWN" ? "UNKNOWN" : "KNOWN",
      existingAnswerSource:
        consent.mostRecentRelevantConsentRecord?.source ?? null,
      confirmationRecommended: true,
    });
  }

  for (const missingItem of missing) {
    const copy = QUESTION_COPY[missingItem.key];
    if (!copy) continue;
    questions.push({
      key: missingItem.key,
      productContext: missingItem.productContext,
      category: copy.category,
      text: copy.text,
      reason: missingItem.reason,
      priority: copy.priority,
      required: missingItem.required,
      canBeSkipped: !missingItem.required,
      askWhen: [`Answer state is ${missingItem.answerState}`],
      dependencies:
        missingItem.productContext === "GENERAL"
          ? []
          : ["Requested product has been identified"],
      answerAlreadyKnown: false,
      currentAnswerState: missingItem.answerState,
      existingAnswerSource: missingItem.source,
      confirmationRecommended: missingItem.answerState === "SKIPPED",
    });
  }

  if (classification.classifiedLeadType === "AUTO_HOME") {
    questions.push({
      key: "bundle.discussion",
      productContext: "BUNDLE",
      category: "Bundle",
      text: "Would you like the licensed agency team to review auto and home together?",
      reason: "Structured evidence supports both product contexts.",
      priority: 80,
      required: false,
      canBeSkipped: true,
      askWhen: ["Both auto and home evidence remain supported"],
      dependencies: ["Product identification is complete"],
      answerAlreadyKnown: false,
      currentAnswerState: "NOT_ASKED",
      existingAnswerSource: null,
      confirmationRecommended: false,
    });
  }

  return questions.toSorted(
    (left, right) =>
      left.priority - right.priority || left.key.localeCompare(right.key),
  );
}
