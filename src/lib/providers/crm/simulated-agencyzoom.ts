import {
  deterministicProviderId,
  InMemoryIdempotencyStore,
  ProviderError,
  type ProviderResult,
} from "@/lib/providers/shared";
import type {
  CrmCommand,
  CrmCommandResult,
  CrmMappingValidation,
  CrmProvider,
} from "@/lib/providers/crm/types";

const EXTERNAL_ID_COMMANDS = new Set([
  "UPDATE_LEAD",
  "MOVE_STAGE",
  "CREATE_TASK",
  "CREATE_NOTE",
  "ASSIGN_LEAD",
  "CREATE_CALLBACK",
  "MARK_DO_NOT_CONTACT",
]);

export class SimulatedAgencyZoomAdapter implements CrmProvider {
  readonly providerName = "SimulatedAgencyZoomAdapter";
  readonly simulated = true;
  private readonly idempotency =
    new InMemoryIdempotencyStore<CrmCommandResult>();

  validateMapping(command: CrmCommand): CrmMappingValidation {
    const missingFields: string[] = [];
    if (
      EXTERNAL_ID_COMMANDS.has(command.type) &&
      typeof command.payload.agencyZoomLeadId !== "string"
    ) {
      missingFields.push("agencyZoomLeadId");
    }
    return {
      valid: missingFields.length === 0,
      missingFields,
      warnings: [],
    };
  }

  async execute(
    command: CrmCommand,
  ): Promise<ProviderResult<CrmCommandResult>> {
    const existing = this.idempotency.get(command.idempotencyKey);
    if (existing) {
      return { ok: true, value: existing, duplicate: true, simulated: true };
    }
    const validation = this.validateMapping(command);
    if (!validation.valid) {
      return {
        ok: false,
        error: new ProviderError(
          "MAPPING_ERROR",
          `Missing CRM mapping: ${validation.missingFields.join(", ")}.`,
          "OPERATOR_REVIEW",
          validation,
        ),
        duplicate: false,
        simulated: true,
      };
    }
    const forceFailure = command.payload.simulateFailure === true;
    const value: CrmCommandResult = {
      providerCommandId: deterministicProviderId(
        "az_cmd",
        command.idempotencyKey,
      ),
      status: forceFailure ? "SIMULATED_FAILED" : "SIMULATED_COMPLETED",
      mappedPayload: {
        ...command.payload,
        simulated: true,
        externalRequestSent: false,
      },
      retryClassification: forceFailure ? "OPERATOR_REVIEW" : "NEVER",
    };
    this.idempotency.set(command.idempotencyKey, value);
    return { ok: true, value, duplicate: false, simulated: true };
  }
}
