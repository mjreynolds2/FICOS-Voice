import type {
  ProviderCommandEnvelope,
  ProviderEventEnvelope,
  ProviderResult,
} from "@/lib/providers/shared";

export type TelephonyCommandType =
  | "START_OUTBOUND_CALL"
  | "ACCEPT_INBOUND_CALL"
  | "GET_CALL_STATUS"
  | "GET_RECORDING_STATUS"
  | "INITIATE_TRANSFER"
  | "CREATE_CONFERENCE"
  | "PLAY_AGENT_WHISPER"
  | "DISCONNECT"
  | "SEND_DTMF"
  | "VALIDATE_WEBHOOK";

export type TelephonyCommand = ProviderCommandEnvelope<
  TelephonyCommandType,
  Record<string, unknown>
>;

export type TelephonyEventType =
  | "CALL_CREATED"
  | "CALL_RINGING"
  | "CALL_ANSWERED"
  | "CALL_COMPLETED"
  | "RECORDING_STATUS_CHANGED"
  | "TRANSFER_STARTED"
  | "TRANSFER_TIMED_OUT"
  | "TRANSFER_COMPLETED"
  | "CONFERENCE_UPDATED"
  | "DTMF_RECEIVED"
  | "WEBHOOK_VALIDATED"
  | "PROVIDER_ERROR";

export type TelephonyEvent = ProviderEventEnvelope<
  TelephonyEventType,
  Record<string, unknown>
>;

export type TelephonyCommandResult = {
  providerCommandId: string;
  state: string;
  events: TelephonyEvent[];
};

export interface TelephonyProvider {
  readonly providerName: string;
  readonly simulated: boolean;
  execute(
    command: TelephonyCommand,
  ): Promise<ProviderResult<TelephonyCommandResult>>;
}
