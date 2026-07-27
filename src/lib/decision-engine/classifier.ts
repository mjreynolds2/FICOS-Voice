import type {
  ClassificationResult,
  DecisionEngineInput,
  ProductSignal,
} from "@/lib/decision-engine/types";

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function productFromText(value: unknown): "AUTO" | "HOME" | "AUTO_HOME" | null {
  const text = stringify(value).toLowerCase();
  if (!text) return null;
  const auto = /\b(auto|automobile|car|vehicle|motor)\b/.test(text);
  const home = /\b(home|homeowner|homeowners|property|dwelling|house)\b/.test(
    text,
  );
  if (auto && home) return "AUTO_HOME";
  if (auto) return "AUTO";
  if (home) return "HOME";
  if (/\b(bundle|bundled|multi[- ]policy)\b/.test(text)) return "AUTO_HOME";
  return null;
}

function confidenceForWeight(weight: number): ProductSignal["confidence"] {
  if (weight >= 70) return "HIGH";
  if (weight >= 35) return "MEDIUM";
  return "LOW";
}

function signal(
  key: string,
  source: string,
  value: unknown,
  weight: number,
  description: string,
): ProductSignal | null {
  const product = productFromText(value);
  return product
    ? {
        key,
        source,
        product,
        weight,
        confidence: confidenceForWeight(weight),
        description,
      }
    : null;
}

function sum(signals: ProductSignal[], product: "AUTO" | "HOME"): number {
  return signals.reduce((total, current) => {
    if (current.product === product) return total + current.weight;
    if (current.product === "AUTO_HOME")
      return total + Math.round(current.weight * 0.8);
    return total;
  }, 0);
}

export function classifyLead(input: DecisionEngineInput): ClassificationResult {
  const signals: ProductSignal[] = [];
  const add = (candidate: ProductSignal | null) => {
    if (candidate) signals.push(candidate);
  };

  if (input.lead.explicitProductType !== "UNKNOWN") {
    signals.push({
      key: "lead.explicit_product_type",
      source: "FICOS lead profile",
      product: input.lead.explicitProductType,
      weight: 100,
      confidence: "HIGH",
      description: `Explicit product type is ${input.lead.explicitProductType}.`,
    });
  }

  const external = input.agencyZoom;
  add(
    signal(
      "agencyzoom.raw_product_type",
      "AgencyZoom raw external product type",
      external?.rawExternalProductType,
      85,
      `AgencyZoom raw product value is "${external?.rawExternalProductType ?? ""}".`,
    ),
  );
  add(
    signal(
      "agencyzoom.pipeline",
      "AgencyZoom pipeline",
      external?.pipeline,
      70,
      `AgencyZoom pipeline is "${external?.pipeline ?? ""}".`,
    ),
  );
  add(
    signal(
      "agencyzoom.stage",
      "AgencyZoom stage",
      external?.stage,
      60,
      `AgencyZoom stage is "${external?.stage ?? ""}".`,
    ),
  );
  add(
    signal(
      "agencyzoom.tags",
      "AgencyZoom tags",
      external?.tags,
      55,
      "AgencyZoom tags include product language.",
    ),
  );
  add(
    signal(
      "agencyzoom.custom_fields",
      "AgencyZoom custom fields",
      external?.customFields,
      50,
      "AgencyZoom custom fields include product language.",
    ),
  );
  add(
    signal(
      "agencyzoom.imported_field_mappings",
      "Imported field mappings",
      external?.importedFieldMappings,
      50,
      "Imported field mappings include product language.",
    ),
  );

  if (input.autoIntake) {
    signals.push({
      key: "intake.auto_record",
      source: "FICOS auto intake",
      product: "AUTO",
      weight: 45,
      confidence: "MEDIUM",
      description: "An auto intake record exists.",
    });
  }
  if (input.autoIntake?.drivers.length) {
    signals.push({
      key: "intake.driver_records",
      source: "FICOS driver records",
      product: "AUTO",
      weight: 70,
      confidence: "HIGH",
      description: `${input.autoIntake.drivers.length} driver record(s) exist.`,
    });
  }
  if (input.autoIntake?.vehicles.length) {
    signals.push({
      key: "intake.vehicle_records",
      source: "FICOS vehicle records",
      product: "AUTO",
      weight: 75,
      confidence: "HIGH",
      description: `${input.autoIntake.vehicles.length} vehicle record(s) exist.`,
    });
  }
  if (input.homeIntake) {
    signals.push({
      key: "intake.home_record",
      source: "FICOS home intake",
      product: "HOME",
      weight: 45,
      confidence: "MEDIUM",
      description: "A home intake record exists.",
    });
  }
  if (
    input.homeIntake &&
    [
      input.homeIntake.propertyAddressState,
      input.homeIntake.dwellingUseState,
      input.homeIntake.yearBuiltState,
      input.homeIntake.roofYearState,
    ].some((state) => state === "KNOWN")
  ) {
    signals.push({
      key: "intake.property_information",
      source: "FICOS property information",
      product: "HOME",
      weight: 75,
      confidence: "HIGH",
      description: "Structured Texas property information exists.",
    });
  }

  add(
    signal(
      "lead.source",
      "FICOS lead source",
      input.lead.source,
      25,
      `Lead source is "${input.lead.source ?? ""}".`,
    ),
  );
  add(
    signal(
      "agencyzoom.source",
      "AgencyZoom source",
      external?.source,
      25,
      `AgencyZoom source is "${external?.source ?? ""}".`,
    ),
  );
  add(
    signal(
      "agencyzoom.vendor",
      "AgencyZoom vendor",
      external?.vendorName,
      25,
      `AgencyZoom vendor is "${external?.vendorName ?? ""}".`,
    ),
  );
  add(
    signal(
      "agencyzoom.original_import_metadata",
      "Original import metadata",
      external?.originalImportMetadata,
      35,
      "Original import metadata includes product language.",
    ),
  );
  add(
    signal(
      "agencyzoom.imported_filename",
      "Imported filename",
      external?.importedFilename,
      10,
      `Imported filename is "${external?.importedFilename ?? ""}".`,
    ),
  );

  const autoScore = sum(signals, "AUTO");
  const homeScore = sum(signals, "HOME");
  const explicitBundle = signals.some(
    (candidate) => candidate.product === "AUTO_HOME" && candidate.weight >= 70,
  );
  const highAutoMetadata = signals.some(
    (candidate) =>
      candidate.product === "AUTO" &&
      candidate.weight >= 70 &&
      !candidate.key.startsWith("intake."),
  );
  const highHomeMetadata = signals.some(
    (candidate) =>
      candidate.product === "HOME" &&
      candidate.weight >= 70 &&
      !candidate.key.startsWith("intake."),
  );
  const structuredAuto = signals.some(
    (candidate) =>
      candidate.product === "AUTO" &&
      candidate.key.startsWith("intake.") &&
      candidate.weight >= 70,
  );
  const structuredHome = signals.some(
    (candidate) =>
      candidate.product === "HOME" &&
      candidate.key.startsWith("intake.") &&
      candidate.weight >= 70,
  );

  let classifiedLeadType: ClassificationResult["classifiedLeadType"];
  let confidence: ClassificationResult["confidence"];
  let reason: string;

  if (explicitBundle || (structuredAuto && structuredHome)) {
    classifiedLeadType = "AUTO_HOME";
    confidence = "HIGH";
    reason =
      "Deterministic evidence supports both auto and home intake as a bundled opportunity.";
  } else if (highAutoMetadata && highHomeMetadata) {
    classifiedLeadType = "CONFLICTING";
    confidence = "HIGH";
    reason =
      "High-priority product metadata conflicts between auto and home; customer or human confirmation is required.";
  } else if (autoScore >= 60 && homeScore >= 60) {
    classifiedLeadType = "AUTO_HOME";
    confidence = "MEDIUM";
    reason =
      "Multiple independent signals support both auto and home, but the evidence is not uniformly high-confidence.";
  } else if (autoScore >= 60 && autoScore >= homeScore + 25) {
    classifiedLeadType = "AUTO";
    confidence = autoScore >= 100 ? "HIGH" : "MEDIUM";
    reason =
      "Auto evidence meets the deterministic threshold and materially outweighs home evidence.";
  } else if (homeScore >= 60 && homeScore >= autoScore + 25) {
    classifiedLeadType = "HOME";
    confidence = homeScore >= 100 ? "HIGH" : "MEDIUM";
    reason =
      "Home evidence meets the deterministic threshold and materially outweighs auto evidence.";
  } else {
    classifiedLeadType = "UNKNOWN";
    confidence = signals.length ? "LOW" : "NONE";
    reason =
      signals.length === 1 && signals[0]?.key === "agencyzoom.imported_filename"
        ? "A filename is only a low-confidence secondary signal and cannot determine the requested product."
        : "Available evidence does not meet the deterministic product threshold.";
  }

  const supports = (candidate: ProductSignal) => {
    if (classifiedLeadType === "AUTO_HOME")
      return (
        candidate.product === "AUTO" ||
        candidate.product === "HOME" ||
        candidate.product === "AUTO_HOME"
      );
    return candidate.product === classifiedLeadType;
  };

  return {
    classifiedLeadType,
    confidence,
    supportingSignals: signals.filter(supports),
    conflictingSignals:
      classifiedLeadType === "UNKNOWN"
        ? signals
        : signals.filter((candidate) => !supports(candidate)),
    reason,
    customerConfirmationRequired:
      classifiedLeadType === "UNKNOWN" ||
      classifiedLeadType === "CONFLICTING" ||
      confidence === "LOW",
    scores: { auto: autoScore, home: homeScore },
  };
}
