import {
  deterministicProviderId,
  InMemoryIdempotencyStore,
  ProviderError,
  type ProviderResult,
} from "@/lib/providers/shared";
import type {
  TelephonyCommand,
  TelephonyCommandResult,
  TelephonyEvent,
  TelephonyProvider,
} from "@/lib/providers/telephony/types";

export class SimulatedTelephonyProvider implements TelephonyProvider {
  readonly providerName = "SimulatedTelephonyProvider";
  readonly simulated = true;
  private readonly idempotency =
    new InMemoryIdempotencyStore<TelephonyCommandResult>();

  async execute(
    command: TelephonyCommand,
  ): Promise<ProviderResult<TelephonyCommandResult>> {
    const existing = this.idempotency.get(command.idempotencyKey);
    if (existing) {
      return { ok: true, value: existing, duplicate: true, simulated: true };
    }
    if (!command.agencyId || !command.idempotencyKey) {
      return {
        ok: false,
        error: new ProviderError(
          "VALIDATION",
          "Agency and idempotency keys are required.",
          "NEVER",
        ),
        duplicate: false,
        simulated: true,
      };
    }

    const eventType =
      command.type === "INITIATE_TRANSFER"
        ? "TRANSFER_STARTED"
        : command.type === "VALIDATE_WEBHOOK"
          ? "WEBHOOK_VALIDATED"
          : command.type === "DISCONNECT"
            ? "CALL_COMPLETED"
            : "CALL_CREATED";
    const event: TelephonyEvent = {
      eventId: deterministicProviderId("tel_evt", command.idempotencyKey),
      type: eventType,
      agencyId: command.agencyId,
      idempotencyKey: `${command.idempotencyKey}:event`,
      occurredAt: command.occurredAt,
      payload: {
        simulated: true,
        externalNetworkRequestSent: false,
        commandType: command.type,
      },
    };
    const value = {
      providerCommandId: deterministicProviderId(
        "tel_cmd",
        command.idempotencyKey,
      ),
      state: eventType,
      events: [event],
    };
    this.idempotency.set(command.idempotencyKey, value);
    return { ok: true, value, duplicate: false, simulated: true };
  }
}
