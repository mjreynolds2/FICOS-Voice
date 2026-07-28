export type SimulationPolicySet = Record<string, Record<string, unknown>>;

export type SimulationArtifact = {
  type:
    | "HANDOFF"
    | "CALLBACK"
    | "STRUCTURED_NOTE"
    | "DO_NOT_CONTACT"
    | "QUEUE_ITEM"
    | "AUTHORIZATION_DENIAL"
    | "PROVIDER_EVENT";
  summary: string;
  data: Record<string, unknown>;
};

export type SimulationReport = {
  scenarioKey: string;
  scenarioName: string;
  passed: boolean;
  expectedOutcome: string;
  actualOutcome: string;
  policyDecisions: string[];
  artifacts: SimulationArtifact[];
  providerEvents: Array<{
    provider: "TELEPHONY" | "REALTIME_VOICE" | "CRM";
    eventType: string;
    idempotencyKey: string;
    duplicateIgnored: boolean;
    retryClassification: string;
  }>;
  externalCallsMade: false;
  externalCrmWrites: false;
  aiModelContacted: false;
};

export type SimulationComparison = {
  scenarioKey: string;
  changed: boolean;
  currentOutcome: string;
  proposedOutcome: string;
  differences: string[];
};
