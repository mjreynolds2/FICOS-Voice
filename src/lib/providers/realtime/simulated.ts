import {
  deterministicProviderId,
  InMemoryIdempotencyStore,
  type ProviderResult,
} from "@/lib/providers/shared";
import type {
  RealtimeVoiceCommand,
  RealtimeVoiceEvent,
  RealtimeVoiceProvider,
  RealtimeVoiceResult,
} from "@/lib/providers/realtime/types";

export type DeterministicTranscriptFixture = {
  key: string;
  entries: Array<{ speaker: "ASSISTANT" | "CUSTOMER"; text: string }>;
};

export class SimulatedRealtimeVoiceProvider implements RealtimeVoiceProvider {
  readonly providerName = "SimulatedRealtimeVoiceProvider";
  readonly simulated = true;
  private readonly idempotency =
    new InMemoryIdempotencyStore<RealtimeVoiceResult>();

  constructor(
    private readonly fixtures: readonly DeterministicTranscriptFixture[] = [],
  ) {}

  async execute(
    command: RealtimeVoiceCommand,
  ): Promise<ProviderResult<RealtimeVoiceResult>> {
    const existing = this.idempotency.get(command.idempotencyKey);
    if (existing) {
      return { ok: true, value: existing, duplicate: true, simulated: true };
    }
    const fixtureKey =
      typeof command.payload.fixtureKey === "string"
        ? command.payload.fixtureKey
        : undefined;
    const fixture = this.fixtures.find((item) => item.key === fixtureKey);
    const type =
      command.type === "CREATE_SESSION"
        ? "SESSION_CREATED"
        : command.type === "TERMINATE_SESSION"
          ? "SESSION_TERMINATED"
          : command.type === "APPEND_AUDIO_INPUT"
            ? "AUDIO_INPUT_RECEIVED"
            : command.type === "RESPOND_TO_TOOL_CALL"
              ? "TOOL_CALL_RESPONSE_RECEIVED"
              : "AUDIO_OUTPUT_PRODUCED";
    const event: RealtimeVoiceEvent = {
      eventId: deterministicProviderId("voice_evt", command.idempotencyKey),
      type,
      agencyId: command.agencyId,
      idempotencyKey: `${command.idempotencyKey}:event`,
      occurredAt: command.occurredAt,
      payload: {
        simulated: true,
        deterministicTranscript: fixture?.entries ?? [],
        aiModelContacted: false,
      },
    };
    const value: RealtimeVoiceResult = {
      sessionId: deterministicProviderId(
        "voice_session",
        command.idempotencyKey,
      ),
      state: type === "SESSION_TERMINATED" ? "TERMINATED" : "ACTIVE",
      events: [event],
      usage: { inputUnits: 0, outputUnits: 0 },
    };
    this.idempotency.set(command.idempotencyKey, value);
    return { ok: true, value, duplicate: false, simulated: true };
  }
}
