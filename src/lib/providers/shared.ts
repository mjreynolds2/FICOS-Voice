export type ProviderCommandEnvelope<TType extends string, TPayload> = {
  commandId: string;
  type: TType;
  agencyId: string;
  idempotencyKey: string;
  occurredAt: string;
  payload: TPayload;
};

export type ProviderEventEnvelope<TType extends string, TPayload> = {
  eventId: string;
  type: TType;
  agencyId: string;
  idempotencyKey: string;
  occurredAt: string;
  payload: TPayload;
};

export type ProviderRetryClassification =
  "NEVER" | "SAFE_IMMEDIATE" | "SAFE_WITH_BACKOFF" | "OPERATOR_REVIEW";

export type ProviderErrorCode =
  | "VALIDATION"
  | "AUTHENTICATION"
  | "AUTHORIZATION"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMIT"
  | "PROVIDER_UNAVAILABLE"
  | "TIMEOUT"
  | "MAPPING_ERROR"
  | "UNKNOWN";

export class ProviderError extends FicosError {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
    readonly retry: ProviderRetryClassification,
    details: Record<string, unknown> = {},
  ) {
    super({
      machineCode: `PROVIDER_${code}`,
      humanDescription: message,
      recoverability:
        retry === "SAFE_IMMEDIATE" || retry === "SAFE_WITH_BACKOFF"
          ? "RETRYABLE"
          : "NON_RETRYABLE",
      details,
    });
  }
}

export type ProviderResult<T> =
  | {
      ok: true;
      value: T;
      duplicate: boolean;
      simulated: true;
    }
  | {
      ok: false;
      error: ProviderError;
      duplicate: false;
      simulated: true;
    };

export class InMemoryIdempotencyStore<T> {
  private readonly values = new Map<string, T>();

  get(key: string) {
    return this.values.get(key);
  }

  set(key: string, value: T) {
    this.values.set(key, value);
  }
}

export function deterministicProviderId(
  prefix: string,
  idempotencyKey: string,
) {
  let hash = 2166136261;
  for (const character of idempotencyKey) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
import { FicosError } from "@/lib/commands/errors";
