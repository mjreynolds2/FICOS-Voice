import type {
  ProviderCommandEnvelope,
  ProviderResult,
} from "@/lib/providers/shared";

export type CrmCommandType =
  | "LOOK_UP_LEAD"
  | "UPDATE_LEAD"
  | "MOVE_STAGE"
  | "CREATE_TASK"
  | "CREATE_NOTE"
  | "ASSIGN_LEAD"
  | "CREATE_CALLBACK"
  | "MARK_DO_NOT_CONTACT"
  | "GET_COMMAND_STATUS"
  | "INGEST_WEBHOOK";

export type CrmCommand = ProviderCommandEnvelope<
  CrmCommandType,
  Record<string, unknown>
>;

export type CrmCommandResult = {
  providerCommandId: string;
  status: "SIMULATED_COMPLETED" | "SIMULATED_FAILED";
  mappedPayload: Record<string, unknown>;
  retryClassification:
    "NEVER" | "SAFE_IMMEDIATE" | "SAFE_WITH_BACKOFF" | "OPERATOR_REVIEW";
};

export type CrmMappingValidation = {
  valid: boolean;
  missingFields: string[];
  warnings: string[];
};

export interface CrmProvider {
  readonly providerName: string;
  readonly simulated: boolean;
  validateMapping(command: CrmCommand): CrmMappingValidation;
  execute(command: CrmCommand): Promise<ProviderResult<CrmCommandResult>>;
}
