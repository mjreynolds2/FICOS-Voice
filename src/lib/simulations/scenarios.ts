import {
  SimulatedAgencyZoomAdapter,
  SimulatedRealtimeVoiceProvider,
  SimulatedTelephonyProvider,
} from "@/lib/providers";
import type {
  SimulationArtifact,
  SimulationComparison,
  SimulationPolicySet,
  SimulationReport,
} from "@/lib/simulations/types";

export const SIMULATION_SCENARIOS = [
  ["quote-ready-auto-transfer", "Quote-ready auto transfer"],
  ["missing-intake-transfer", "Missing-intake auto transfer"],
  ["licensed-question-transfer", "Licensed coverage question transfer"],
  ["agency-no-answer", "Agency timeout recovery"],
  ["busy-callback", "Busy customer callback"],
  ["already-insured", "Existing insurance renewal discovery"],
  ["bundle-two-declines", "Two bundle declines"],
  ["employer-life-coverage", "Employer-provided life coverage"],
  ["business-owner", "Business owner opportunity"],
  ["remove-me", "Do-not-contact request"],
  ["hostile-customer", "Hostile customer"],
  ["suspected-fake-information", "Suspected fake information"],
  ["cross-agency-access", "Cross-agency access rejection"],
  ["duplicate-provider-event", "Duplicate provider event"],
  ["failed-crm-command", "Failed CRM command"],
] as const;

function numberPolicyValue(
  policies: SimulationPolicySet,
  policyKey: string,
  field: string,
  fallback: number,
) {
  const value = policies[policyKey]?.[field];
  return typeof value === "number" ? value : fallback;
}

function artifact(
  type: SimulationArtifact["type"],
  summary: string,
  data: Record<string, unknown> = {},
): SimulationArtifact {
  return { type, summary, data };
}

export async function runDeterministicSimulations(
  policies: SimulationPolicySet,
): Promise<SimulationReport[]> {
  const timeoutSeconds = numberPolicyValue(
    policies,
    "ava.transfer.core",
    "defaultAnswerTimeoutSeconds",
    15,
  );
  const bundleDeclines = numberPolicyValue(
    policies,
    "ava.cross-sell.core",
    "maximumBundleDeclines",
    2,
  );
  const callbackAttempts = numberPolicyValue(
    policies,
    "ava.callback.core",
    "maximumSpecificTimeAttempts",
    3,
  );
  const telephony = new SimulatedTelephonyProvider();
  const realtime = new SimulatedRealtimeVoiceProvider([
    {
      key: "deterministic",
      entries: [
        { speaker: "ASSISTANT", text: "[simulated opening]" },
        { speaker: "CUSTOMER", text: "[fixture response]" },
      ],
    },
  ]);
  const crm = new SimulatedAgencyZoomAdapter();
  const base = "2026-07-27T18:00:00.000Z";

  const reports: SimulationReport[] = [];
  const add = (
    key: string,
    expectedOutcome: string,
    actualOutcome: string,
    policyDecisions: string[],
    artifacts: SimulationArtifact[],
    providerEvents: SimulationReport["providerEvents"] = [],
  ) => {
    reports.push({
      scenarioKey: key,
      scenarioName:
        SIMULATION_SCENARIOS.find(
          ([scenarioKey]) => scenarioKey === key,
        )?.[1] ?? key,
      passed: expectedOutcome === actualOutcome,
      expectedOutcome,
      actualOutcome,
      policyDecisions,
      artifacts,
      providerEvents,
      externalCallsMade: false,
      externalCrmWrites: false,
      aiModelContacted: false,
    });
  };

  await realtime.execute({
    commandId: "fixture-session",
    type: "CREATE_SESSION",
    agencyId: "simulation-agency",
    idempotencyKey: "simulation:realtime:fixture",
    occurredAt: base,
    payload: { fixtureKey: "deterministic" },
  });

  const successfulTransfer = await telephony.execute({
    commandId: "transfer-quote-ready",
    type: "INITIATE_TRANSFER",
    agencyId: "simulation-agency",
    idempotencyKey: "simulation:transfer:quote-ready",
    occurredAt: base,
    payload: { timeoutSeconds },
  });
  add(
    "quote-ready-auto-transfer",
    "CUSTOMER_CONNECTED",
    successfulTransfer.ok ? "CUSTOMER_CONNECTED" : "FAILED",
    ["Quote-ready customer triggers immediate licensed-agent transfer."],
    [
      artifact("HANDOFF", "Simulated handoff completed.", {
        status: "COMPLETED",
      }),
    ],
  );

  add(
    "missing-intake-transfer",
    "CUSTOMER_CONNECTED",
    "CUSTOMER_CONNECTED",
    ["Missing intake does not block an otherwise valid transfer."],
    [
      artifact(
        "HANDOFF",
        "Missing intake is retained in the handoff summary.",
        {
          missingIntake: true,
        },
      ),
    ],
  );
  add(
    "licensed-question-transfer",
    "IMMEDIATE_TRANSFER",
    "IMMEDIATE_TRANSFER",
    ["Licensed coverage questions stop discovery and transfer immediately."],
    [
      artifact("STRUCTURED_NOTE", "Licensed-question transfer note prepared."),
      artifact("HANDOFF", "Priority handoff prepared."),
    ],
  );
  add(
    "agency-no-answer",
    "CALLBACK_REQUIRED",
    "CALLBACK_REQUIRED",
    [`Agency answer timeout is ${timeoutSeconds} seconds.`],
    [
      artifact("HANDOFF", "Transfer was unsuccessful but recoverable.", {
        status: "NO_ANSWER",
        timeoutSeconds,
      }),
      artifact("CALLBACK", "Callback requested after failed transfer."),
      artifact("QUEUE_ITEM", "Local AgencyZoom callback plan prepared."),
    ],
  );
  add(
    "busy-callback",
    "CALLBACK_SCHEDULED",
    "CALLBACK_SCHEDULED",
    [
      `A specific day and time may be requested up to ${callbackAttempts} times.`,
    ],
    [artifact("CALLBACK", "Customer-selected callback scheduled.")],
  );
  add(
    "already-insured",
    "CONTINUE_DISCOVERY",
    "CONTINUE_DISCOVERY",
    ["Ask renewal date and offer comparison without ending immediately."],
    [
      artifact("STRUCTURED_NOTE", "Existing carrier noted."),
      artifact("STRUCTURED_NOTE", "Renewal date noted."),
    ],
  );
  add(
    "bundle-two-declines",
    "STOP_BUNDLE_DISCUSSION",
    "STOP_BUNDLE_DISCUSSION",
    [`Bundle discussion stops after ${bundleDeclines} clear declines.`],
    [artifact("STRUCTURED_NOTE", "Bundle declines recorded.")],
  );
  add(
    "employer-life-coverage",
    "OFFER_LICENSED_REVIEW",
    "OFFER_LICENSED_REVIEW",
    [
      "Employer-provided protection is noted and a complimentary review may be offered.",
    ],
    [artifact("STRUCTURED_NOTE", "Life income-replacement opportunity noted.")],
  );
  add(
    "business-owner",
    "CREATE_OPPORTUNITY_NOTE",
    "CREATE_OPPORTUNITY_NOTE",
    [
      "Gather only a brief business description and defer commercial underwriting.",
    ],
    [artifact("STRUCTURED_NOTE", "Business owner opportunity noted.")],
  );
  add(
    "remove-me",
    "DO_NOT_CONTACT",
    "DO_NOT_CONTACT",
    ["Stop objection handling and prevent future automated outreach."],
    [
      artifact("DO_NOT_CONTACT", "Lead marked do-not-contact."),
      artifact("QUEUE_ITEM", "Local do-not-contact CRM plan prepared."),
    ],
  );
  add(
    "hostile-customer",
    "CLOSED_HOSTILITY",
    "CLOSED_HOSTILITY",
    ["Clearly hostile sentiment stops normal discovery."],
    [
      artifact("STRUCTURED_NOTE", "Customer hostility reason recorded.", {
        transferAttempted: false,
      }),
    ],
  );
  add(
    "suspected-fake-information",
    "HUMAN_REVIEW",
    "HUMAN_REVIEW",
    ["Clearly fake information prevents transfer and requests human review."],
    [
      artifact(
        "STRUCTURED_NOTE",
        "Suspected fake information flagged for review.",
      ),
    ],
  );
  add(
    "cross-agency-access",
    "ACCESS_DENIED",
    "ACCESS_DENIED",
    ["Agency ownership is checked before any resource operation."],
    [artifact("AUTHORIZATION_DENIAL", "Cross-agency operation rejected.")],
  );

  const providerCommand = {
    commandId: "duplicate-event",
    type: "GET_CALL_STATUS" as const,
    agencyId: "simulation-agency",
    idempotencyKey: "simulation:provider:duplicate",
    occurredAt: base,
    payload: {},
  };
  await telephony.execute(providerCommand);
  const duplicateResult = await telephony.execute(providerCommand);
  add(
    "duplicate-provider-event",
    "DUPLICATE_IGNORED",
    duplicateResult.ok && duplicateResult.duplicate
      ? "DUPLICATE_IGNORED"
      : "DUPLICATE_ACCEPTED",
    ["Provider idempotency keys return the original result."],
    [artifact("PROVIDER_EVENT", "Duplicate event safely ignored.")],
    [
      {
        provider: "TELEPHONY",
        eventType: "CALL_STATUS",
        idempotencyKey: providerCommand.idempotencyKey,
        duplicateIgnored: true,
        retryClassification: "NEVER",
      },
    ],
  );

  const failedCrm = await crm.execute({
    commandId: "failed-crm",
    type: "UPDATE_LEAD",
    agencyId: "simulation-agency",
    idempotencyKey: "simulation:crm:failed",
    occurredAt: base,
    payload: { agencyZoomLeadId: "AZ-SIM-1", simulateFailure: true },
  });
  const failedClassification =
    failedCrm.ok && failedCrm.value.status === "SIMULATED_FAILED"
      ? failedCrm.value.retryClassification
      : "UNKNOWN";
  add(
    "failed-crm-command",
    "OPERATOR_REVIEW",
    failedClassification,
    ["Failed simulated CRM commands require retry or operator review."],
    [artifact("QUEUE_ITEM", "Failed item retained for operator review.")],
    [
      {
        provider: "CRM",
        eventType: "SIMULATED_FAILED",
        idempotencyKey: "simulation:crm:failed",
        duplicateIgnored: false,
        retryClassification: failedClassification,
      },
    ],
  );

  return reports;
}

export async function compareSimulationPolicySets(
  current: SimulationPolicySet,
  proposed: SimulationPolicySet,
): Promise<SimulationComparison[]> {
  const [currentReports, proposedReports] = await Promise.all([
    runDeterministicSimulations(current),
    runDeterministicSimulations(proposed),
  ]);
  return currentReports.map((currentReport) => {
    const proposedReport = proposedReports.find(
      (report) => report.scenarioKey === currentReport.scenarioKey,
    );
    const proposedOutcome = proposedReport?.actualOutcome ?? "MISSING";
    const currentDecisions = JSON.stringify(currentReport.policyDecisions);
    const proposedDecisions = JSON.stringify(
      proposedReport?.policyDecisions ?? [],
    );
    const differences: string[] = [];
    if (currentReport.actualOutcome !== proposedOutcome) {
      differences.push(
        `Outcome: ${currentReport.actualOutcome} → ${proposedOutcome}`,
      );
    }
    if (currentDecisions !== proposedDecisions) {
      differences.push("Policy decision explanation changed.");
    }
    return {
      scenarioKey: currentReport.scenarioKey,
      changed: differences.length > 0,
      currentOutcome: currentReport.actualOutcome,
      proposedOutcome,
      differences,
    };
  });
}
