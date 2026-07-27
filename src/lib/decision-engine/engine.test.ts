import { describe, expect, it } from "vitest";
import { SUPPORTED_AGENCY_ZOOM_COMMANDS } from "@/lib/decision-engine/agencyzoom-planner";
import { classifyLead } from "@/lib/decision-engine/classifier";
import { generateDecisionPlan } from "@/lib/decision-engine/engine";
import type {
  DecisionAutoIntake,
  DecisionEngineInput,
  DecisionHomeIntake,
} from "@/lib/decision-engine/types";

function completeAuto(): DecisionAutoIntake {
  return {
    completionState: "COMPLETE",
    currentlyInsured: true,
    currentlyInsuredState: "KNOWN",
    currentCarrierState: "KNOWN",
    policyExpirationState: "KNOWN",
    desiredEffectiveState: "KNOWN",
    garagingAddressState: "KNOWN",
    garagingCityState: "KNOWN",
    garagingPostalCodeState: "KNOWN",
    drivers: [
      {
        firstName: "Jamie",
        lastName: "Torres",
        dateOfBirthState: "KNOWN",
        licenseStateState: "KNOWN",
        licenseNumberState: "KNOWN",
      },
    ],
    vehicles: [
      {
        yearState: "KNOWN",
        makeState: "KNOWN",
        modelState: "KNOWN",
        vinState: "KNOWN",
        ownership: "Financed",
      },
    ],
  };
}

function completeHome(): DecisionHomeIntake {
  return {
    completionState: "COMPLETE",
    propertyAddressState: "KNOWN",
    propertyCityState: "KNOWN",
    propertyPostalCodeState: "KNOWN",
    dwellingUseState: "KNOWN",
    ownershipState: "KNOWN",
    constructionTypeState: "KNOWN",
    yearBuiltState: "KNOWN",
    squareFeetState: "KNOWN",
    roofYearState: "KNOWN",
    currentlyInsured: true,
    currentlyInsuredState: "KNOWN",
    currentCarrierState: "KNOWN",
    desiredEffectiveState: "KNOWN",
  };
}

function baseInput(
  overrides: Partial<DecisionEngineInput> = {},
): DecisionEngineInput {
  const input: DecisionEngineInput = {
    lead: {
      id: "lead-1",
      agencyId: "agency-1",
      firstName: "Jamie",
      lastName: "Torres",
      explicitProductType: "UNKNOWN",
      status: "NEW",
      source: "Texas referral",
      archivedAt: null,
      nextCallbackAt: null,
      version: 4,
      assignedToId: "producer-1",
    },
    contacts: [
      {
        id: "contact-1",
        method: "PHONE",
        value: "(214) 555-0100",
        isPrimary: true,
      },
    ],
    consentRecords: [
      {
        id: "consent-1",
        contactId: "contact-1",
        method: "PHONE",
        status: "GRANTED",
        source: "Texas web form",
        capturedAt: "2026-07-26T18:00:00.000Z",
      },
    ],
    autoIntake: null,
    homeIntake: null,
    agencyZoom: {
      agencyZoomLeadId: "AZ-100",
      pipeline: "Unclassified",
      stage: "New",
      lastSynchronizedAt: "2026-07-26T17:00:00.000Z",
      externalRecordVersion: "v3",
    },
  };
  return {
    ...input,
    ...overrides,
    lead: { ...input.lead, ...overrides.lead },
  };
}

describe("Texas lead classification", () => {
  it("classifies an explicit auto lead using corroborating pipeline evidence", () => {
    const result = classifyLead(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO",
        },
        agencyZoom: {
          pipeline: "Texas Auto",
          rawExternalProductType: "Automobile",
        },
      }),
    );
    expect(result.classifiedLeadType).toBe("AUTO");
    expect(result.confidence).toBe("HIGH");
    expect(result.supportingSignals.length).toBeGreaterThan(1);
  });

  it("classifies an explicit home lead", () => {
    const result = classifyLead(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "HOME",
        },
        agencyZoom: { pipeline: "Texas Homeowners" },
      }),
    );
    expect(result.classifiedLeadType).toBe("HOME");
  });

  it("classifies a bundled lead", () => {
    const result = classifyLead(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO_HOME",
        },
        autoIntake: completeAuto(),
        homeIntake: completeHome(),
      }),
    );
    expect(result.classifiedLeadType).toBe("AUTO_HOME");
    expect(result.customerConfirmationRequired).toBe(false);
  });

  it("classifies auto from driver and vehicle evidence", () => {
    const result = classifyLead(
      baseInput({
        autoIntake: completeAuto(),
        agencyZoom: null,
      }),
    );
    expect(result.classifiedLeadType).toBe("AUTO");
    expect(result.supportingSignals.map((signal) => signal.key)).toEqual(
      expect.arrayContaining([
        "intake.driver_records",
        "intake.vehicle_records",
      ]),
    );
  });

  it("classifies home from structured property evidence", () => {
    const result = classifyLead(
      baseInput({
        homeIntake: completeHome(),
        agencyZoom: null,
      }),
    );
    expect(result.classifiedLeadType).toBe("HOME");
    expect(result.supportingSignals.map((signal) => signal.key)).toContain(
      "intake.property_information",
    );
  });

  it("keeps a lead unknown when evidence is insufficient", () => {
    const result = classifyLead(baseInput({ agencyZoom: null }));
    expect(result.classifiedLeadType).toBe("UNKNOWN");
    expect(result.customerConfirmationRequired).toBe(true);
  });

  it("reports conflicting high-priority evidence without guessing", () => {
    const result = classifyLead(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO",
        },
        agencyZoom: {
          rawExternalProductType: "Homeowners",
          pipeline: "Texas Home",
        },
      }),
    );
    expect(result.classifiedLeadType).toBe("CONFLICTING");
    expect(result.customerConfirmationRequired).toBe(true);
    expect(result.conflictingSignals.length).toBeGreaterThan(0);
  });

  it("treats a filename as low-confidence secondary evidence only", () => {
    const result = classifyLead(
      baseInput({
        agencyZoom: { importedFilename: "auto-leads-july.csv" },
      }),
    );
    expect(result.classifiedLeadType).toBe("UNKNOWN");
    expect(result.confidence).toBe("LOW");
  });
});

describe("deterministic decision planning", () => {
  it("creates an incomplete auto plan", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO",
        },
        autoIntake: {
          ...completeAuto(),
          garagingAddressState: "NOT_ASKED",
          desiredEffectiveState: "UNKNOWN",
        },
      }),
    );
    expect(plan.productRecommendations.primary).toBe("AUTO");
    expect(plan.nextAction.action).toBe("COMPLETE_AUTO_INTAKE");
    expect(plan.missingInformation.map((item) => item.key)).toContain(
      "auto.garaging_address",
    );
  });

  it("creates a home plan", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "HOME",
        },
        homeIntake: {
          ...completeHome(),
          roofYearState: "UNKNOWN",
        },
      }),
    );
    expect(plan.productRecommendations.primary).toBe("HOME");
    expect(plan.nextAction.action).toBe("COMPLETE_HOME_INTAKE");
  });

  it("creates a bundled plan without duplicate general questions", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO_HOME",
        },
        autoIntake: completeAuto(),
        homeIntake: completeHome(),
      }),
    );
    expect(plan.productRecommendations.primary).toBe("AUTO_HOME_BUNDLE");
    expect(plan.bundleOpportunity.exists).toBe(true);
    expect(
      plan.questions.filter((question) => question.key === "bundle.discussion"),
    ).toHaveLength(1);
  });

  it("asks product identification first for an unknown lead", () => {
    const plan = generateDecisionPlan(baseInput({ agencyZoom: null }));
    expect(plan.nextAction.action).toBe("CONFIRM_LEAD_TYPE");
    expect(plan.questions[0]?.key).toBe("product.identification");
  });

  it("does not infer consent from a phone number", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO",
        },
        consentRecords: [],
      }),
    );
    expect(plan.consent.effectiveConsentState).toBe("UNKNOWN");
    expect(plan.consent.contactMethodsCurrentlySupported).toEqual([]);
    expect(plan.nextAction.action).toBe("CONFIRM_CONSENT");
  });

  it.each(["DENIED", "REVOKED"] as const)(
    "blocks planned contact when consent is %s",
    (status) => {
      const plan = generateDecisionPlan(
        baseInput({
          lead: {
            ...baseInput().lead,
            explicitProductType: "HOME",
          },
          consentRecords: [
            {
              ...baseInput().consentRecords[0]!,
              status,
            },
          ],
          homeIntake: completeHome(),
        }),
      );
      expect(plan.readiness.status).toBe("BLOCKED");
      expect(plan.readiness.contactMayProceed).toBe(false);
      expect(plan.nextAction.action).toBe("DO_NOT_CONTACT");
    },
  );

  it("identifies quote-ready intake using the transparent score", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO",
        },
        autoIntake: completeAuto(),
      }),
    );
    expect(plan.missingInformation).toEqual([]);
    expect(plan.readiness.score).toBe(100);
    expect(plan.readiness.status).toBe("READY");
    expect(plan.nextAction.action).toBe("PREPARE_FOR_QUOTE");
  });

  it("returns identical output for identical input", () => {
    const input = baseInput({
      lead: {
        ...baseInput().lead,
        explicitProductType: "AUTO",
      },
      autoIntake: completeAuto(),
    });
    expect(generateDecisionPlan(input)).toEqual(generateDecisionPlan(input));
  });
});

describe("AgencyZoom command planning", () => {
  it("plans stage, note, and task recommendations without execution", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "HOME",
        },
        homeIntake: {
          ...completeHome(),
          roofYearState: "NOT_ASKED",
        },
      }),
    );
    const types = plan.agencyZoomCommands.map((command) => command.commandType);
    expect(types).toEqual(
      expect.arrayContaining([
        "MOVE_AGENCY_ZOOM_LEAD_STAGE",
        "ADD_AGENCY_ZOOM_NOTE",
        "CREATE_AGENCY_ZOOM_TASK",
      ]),
    );
    expect(
      plan.agencyZoomCommands.every(
        (command) =>
          command.lifecycleState === "RECOMMENDED" &&
          command.requiresHumanApproval,
      ),
    ).toBe(true);
    expect(
      plan.agencyZoomCommands.some(
        (command) => command.lifecycleState === ("EXECUTED" as never),
      ),
    ).toBe(false);
  });

  it("reports missing AgencyZoom inputs and a synchronization recommendation", () => {
    const plan = generateDecisionPlan(
      baseInput({
        lead: {
          ...baseInput().lead,
          explicitProductType: "AUTO",
        },
        autoIntake: completeAuto(),
        agencyZoom: null,
      }),
    );
    expect(plan.agencyZoomCommands[0]?.commandType).toBe(
      "REQUEST_AGENCY_ZOOM_SYNCHRONIZATION",
    );
    const note = plan.agencyZoomCommands.find(
      (command) => command.commandType === "ADD_AGENCY_ZOOM_NOTE",
    );
    expect(note?.readyToExecute).toBe(false);
    expect(note?.missingRequiredValues).toContain("agencyZoomLeadId");
  });

  it("uses a deterministic idempotency basis", () => {
    const input = baseInput({
      lead: {
        ...baseInput().lead,
        explicitProductType: "AUTO",
      },
      autoIntake: completeAuto(),
    });
    const first = generateDecisionPlan(input).agencyZoomCommands;
    const second = generateDecisionPlan(input).agencyZoomCommands;
    expect(first.map((command) => command.idempotencyBasis)).toEqual(
      second.map((command) => command.idempotencyBasis),
    );
  });

  it("registers every deferred AgencyZoom command type", () => {
    expect(SUPPORTED_AGENCY_ZOOM_COMMANDS).toHaveLength(10);
  });
});
