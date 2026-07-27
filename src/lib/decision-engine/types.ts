export type AnswerStateValue = "KNOWN" | "UNKNOWN" | "SKIPPED" | "NOT_ASKED";

export type ConsentStateValue = "GRANTED" | "DENIED" | "REVOKED" | "UNKNOWN";

export type ClassifiedProduct =
  "AUTO" | "HOME" | "AUTO_HOME" | "UNKNOWN" | "CONFLICTING";

export type ClassificationConfidenceValue = "HIGH" | "MEDIUM" | "LOW" | "NONE";

export type ProductSignal = {
  key: string;
  source: string;
  product: "AUTO" | "HOME" | "AUTO_HOME";
  weight: number;
  confidence: Exclude<ClassificationConfidenceValue, "NONE">;
  description: string;
};

export type ClassificationResult = {
  classifiedLeadType: ClassifiedProduct;
  confidence: ClassificationConfidenceValue;
  supportingSignals: ProductSignal[];
  conflictingSignals: ProductSignal[];
  reason: string;
  customerConfirmationRequired: boolean;
  scores: {
    auto: number;
    home: number;
  };
};

export type DecisionContact = {
  id: string;
  method: "PHONE" | "EMAIL" | "SMS";
  value: string;
  isPrimary: boolean;
};

export type DecisionConsentRecord = {
  id: string;
  contactId?: string | null;
  method: "PHONE" | "EMAIL" | "SMS";
  status: ConsentStateValue;
  source: string;
  capturedAt: string;
};

export type DecisionAgencyZoomProfile = {
  agencyZoomLeadId?: string | null;
  source?: string | null;
  vendorName?: string | null;
  pipeline?: string | null;
  stage?: string | null;
  externalStatus?: string | null;
  externalAssignee?: string | null;
  tags?: unknown;
  customFields?: unknown;
  importedFieldMappings?: unknown;
  importedFilename?: string | null;
  importedAt?: string | null;
  rawExternalProductType?: string | null;
  originalImportMetadata?: unknown;
  lastSynchronizedAt?: string | null;
  externalRecordVersion?: string | null;
};

export type DecisionDriver = {
  firstName: string;
  lastName: string;
  dateOfBirthState: AnswerStateValue;
  licenseStateState: AnswerStateValue;
  licenseNumberState: AnswerStateValue;
};

export type DecisionVehicle = {
  yearState: AnswerStateValue;
  makeState: AnswerStateValue;
  modelState: AnswerStateValue;
  vinState: AnswerStateValue;
  ownership?: string | null;
};

export type DecisionAutoIntake = {
  completionState: string;
  currentlyInsured?: boolean | null;
  currentlyInsuredState: AnswerStateValue;
  currentCarrierState: AnswerStateValue;
  policyExpirationState: AnswerStateValue;
  desiredEffectiveState: AnswerStateValue;
  garagingAddressState: AnswerStateValue;
  garagingCityState: AnswerStateValue;
  garagingPostalCodeState: AnswerStateValue;
  drivers: DecisionDriver[];
  vehicles: DecisionVehicle[];
};

export type DecisionHomeIntake = {
  completionState: string;
  propertyAddressState: AnswerStateValue;
  propertyCityState: AnswerStateValue;
  propertyPostalCodeState: AnswerStateValue;
  dwellingUseState: AnswerStateValue;
  ownershipState: AnswerStateValue;
  constructionTypeState: AnswerStateValue;
  yearBuiltState: AnswerStateValue;
  squareFeetState: AnswerStateValue;
  roofYearState: AnswerStateValue;
  currentlyInsured?: boolean | null;
  currentlyInsuredState: AnswerStateValue;
  currentCarrierState: AnswerStateValue;
  desiredEffectiveState: AnswerStateValue;
};

export type DecisionEngineInput = {
  lead: {
    id: string;
    agencyId: string;
    firstName: string;
    lastName: string;
    explicitProductType: "AUTO" | "HOME" | "AUTO_HOME" | "UNKNOWN";
    status: string;
    source?: string | null;
    archivedAt?: string | null;
    nextCallbackAt?: string | null;
    version: number;
    assignedToId?: string | null;
  };
  contacts: DecisionContact[];
  consentRecords: DecisionConsentRecord[];
  autoIntake?: DecisionAutoIntake | null;
  homeIntake?: DecisionHomeIntake | null;
  agencyZoom?: DecisionAgencyZoomProfile | null;
};

export type ConsentEvaluation = {
  effectiveConsentState: ConsentStateValue;
  mostRecentRelevantConsentRecord: DecisionConsentRecord | null;
  contactMethodsCurrentlySupported: Array<"PHONE" | "EMAIL" | "SMS">;
  blockingIssues: string[];
  confirmationRequired: boolean;
  recommendedConsentQuestion: string | null;
  methodStates: Array<{
    method: "PHONE" | "EMAIL" | "SMS";
    state: ConsentStateValue;
    hasContactRoute: boolean;
    latestRecordId: string | null;
  }>;
};

export type MissingInformationItem = {
  key: string;
  productContext: "GENERAL" | "AUTO" | "HOME";
  label: string;
  answerState: AnswerStateValue;
  required: boolean;
  reason: string;
  source: string;
};

export type DecisionQuestion = {
  key: string;
  productContext: "GENERAL" | "AUTO" | "HOME" | "BUNDLE";
  category: string;
  text: string;
  reason: string;
  priority: number;
  required: boolean;
  canBeSkipped: boolean;
  askWhen: string[];
  dependencies: string[];
  answerAlreadyKnown: boolean;
  currentAnswerState: AnswerStateValue;
  existingAnswerSource: string | null;
  confirmationRecommended: boolean;
};

export type ReadinessResult = {
  status: "READY" | "CONDITIONAL" | "BLOCKED" | "HUMAN_REVIEW";
  score: number;
  blockingIssues: string[];
  warnings: string[];
  contactMayProceed: boolean;
  humanReviewRecommended: boolean;
  scoringBreakdown: Array<{
    key: string;
    points: number;
    explanation: string;
  }>;
};

export type PlannedAgencyZoomCommand = {
  commandType:
    | "MOVE_AGENCY_ZOOM_LEAD_STAGE"
    | "ASSIGN_AGENCY_ZOOM_LEAD"
    | "REASSIGN_AGENCY_ZOOM_LEAD"
    | "ADD_AGENCY_ZOOM_NOTE"
    | "CREATE_AGENCY_ZOOM_TASK"
    | "UPDATE_AGENCY_ZOOM_LEAD"
    | "MARK_AGENCY_ZOOM_LEAD_QUOTED"
    | "MARK_AGENCY_ZOOM_LEAD_CONTACTED"
    | "MARK_AGENCY_ZOOM_LEAD_DEAD"
    | "REQUEST_AGENCY_ZOOM_SYNCHRONIZATION";
  lifecycleState: "RECOMMENDED";
  reason: string;
  requiredInputs: string[];
  currentKnownValues: Record<string, string | number | boolean | null>;
  missingRequiredValues: string[];
  readyToExecute: boolean;
  idempotencyBasis: string;
  originatingEngineVersion: string;
  executionTiming:
    | "IMMEDIATE_AFTER_APPROVAL"
    | "BEFORE_CONTACT"
    | "AFTER_CONTACT"
    | "WHEN_QUOTE_READY"
    | "AT_CALLBACK_TIME"
    | "MANUAL_REVIEW";
  requiresHumanApproval: boolean;
};

export type RecommendedNextAction = {
  action:
    | "READY_FOR_PLANNED_CONTACT"
    | "NEEDS_HUMAN_REVIEW"
    | "CONFIRM_LEAD_TYPE"
    | "CONFIRM_CONSENT"
    | "COMPLETE_AUTO_INTAKE"
    | "COMPLETE_HOME_INTAKE"
    | "COMPLETE_BUNDLED_INTAKE"
    | "SCHEDULE_CALLBACK"
    | "PREPARE_FOR_QUOTE"
    | "PREPARE_TRANSFER"
    | "DO_NOT_CONTACT"
    | "ARCHIVE_OR_REVIEW_DUPLICATE"
    | "AWAIT_AGENCY_ZOOM_SYNCHRONIZATION";
  label: string;
  reason: string;
  blockingConditions: string[];
};

export type CallFlowStep = {
  key: string;
  label: string;
  purpose: string;
  questionKeys: string[];
  promptAssetKey: string | null;
  disposition: "REQUIRED" | "CONDITIONAL" | "OPTIONAL";
};

export type DecisionEngineOutput = {
  engineVersion: string;
  texasRulesVersion: string;
  promptSetVersion: string;
  leadIdentity: {
    leadId: string;
    agencyId: string;
    classifiedLeadType: ClassifiedProduct;
    classificationConfidence: ClassificationConfidenceValue;
    classificationEvidence: ProductSignal[];
    source: string | null;
    vendor: string | null;
  };
  classification: ClassificationResult;
  readiness: ReadinessResult;
  consent: ConsentEvaluation;
  missingInformation: MissingInformationItem[];
  questions: DecisionQuestion[];
  productRecommendations: {
    primary:
      | "AUTO"
      | "HOME"
      | "AUTO_HOME_BUNDLE"
      | "HUMAN_REVIEW"
      | "INSUFFICIENT_INFORMATION";
    reasons: string[];
    prohibitedPromises: string[];
  };
  bundleOpportunity: {
    exists: boolean;
    reason: string;
  };
  callFlow: CallFlowStep[];
  agencyZoomCommands: PlannedAgencyZoomCommand[];
  nextAction: RecommendedNextAction;
  promptReferences: Array<{
    stableKey: string;
    version: number;
  }>;
};
