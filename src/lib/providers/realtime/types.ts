import type {
  ProviderCommandEnvelope,
  ProviderEventEnvelope,
  ProviderResult,
} from "@/lib/providers/shared";

export type RealtimeSessionState =
  "NEW" | "ACTIVE" | "INTERRUPTED" | "TERMINATING" | "TERMINATED" | "FAILED";

export type RealtimeVoiceCommandType =
  | "CREATE_SESSION"
  | "TERMINATE_SESSION"
  | "APPEND_AUDIO_INPUT"
  | "REQUEST_AUDIO_OUTPUT"
  | "RESPOND_TO_TOOL_CALL";

export type RealtimeVoiceCommand = ProviderCommandEnvelope<
  RealtimeVoiceCommandType,
  Record<string, unknown>
>;

export type RealtimeVoiceEventType =
  | "SESSION_CREATED"
  | "SESSION_TERMINATED"
  | "AUDIO_INPUT_RECEIVED"
  | "AUDIO_OUTPUT_PRODUCED"
  | "TRANSCRIPT_RECEIVED"
  | "INTERRUPTION_RECEIVED"
  | "TOOL_CALL_REQUESTED"
  | "TOOL_CALL_RESPONSE_RECEIVED"
  | "MODEL_ERROR"
  | "USAGE_RECORDED";

export type RealtimeVoiceEvent = ProviderEventEnvelope<
  RealtimeVoiceEventType,
  Record<string, unknown>
>;

export type RealtimeVoiceResult = {
  sessionId: string;
  state: RealtimeSessionState;
  events: RealtimeVoiceEvent[];
  usage: { inputUnits: number; outputUnits: number };
};

export interface RealtimeVoiceProvider {
  readonly providerName: string;
  readonly simulated: boolean;
  execute(
    command: RealtimeVoiceCommand,
  ): Promise<ProviderResult<RealtimeVoiceResult>>;
}
