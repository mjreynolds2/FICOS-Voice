import type { RuntimeConfig } from "@/lib/config/runtime-config";
import { sanitizePersistenceValue } from "@/lib/privacy/persistence-sanitizer";

const SECRET_KEY =
  /(secret|token|password|credential|api[_-]?key|authorization|cookie)/i;

export class SecretValue {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
    Object.freeze(this);
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return "[REDACTED]";
  }

  toJSON(): string {
    return "[REDACTED]";
  }
}

export type CredentialVault = Readonly<{
  databaseUrl: SecretValue;
  devSessionSecret: SecretValue;
  openAiApiKey?: SecretValue;
  twilioAccountSid?: SecretValue;
  twilioAuthToken?: SecretValue;
  agencyZoomApiKey?: SecretValue;
  jwtSigningSecret?: SecretValue;
}>;

function secret(value: string | undefined): SecretValue | undefined {
  return value ? new SecretValue(value) : undefined;
}

export function loadCredentialVault(config: RuntimeConfig): CredentialVault {
  return Object.freeze({
    databaseUrl: new SecretValue(config.DATABASE_URL),
    devSessionSecret: new SecretValue(config.DEV_SESSION_SECRET),
    openAiApiKey: secret(config.OPENAI_API_KEY),
    twilioAccountSid: secret(config.TWILIO_ACCOUNT_SID),
    twilioAuthToken: secret(config.TWILIO_AUTH_TOKEN),
    agencyZoomApiKey: secret(config.AGENCYZOOM_API_KEY),
    jwtSigningSecret: secret(config.JWT_SIGNING_SECRET),
  });
}

export function redactSecrets(value: unknown, key = ""): unknown {
  if (SECRET_KEY.test(key)) return "[REDACTED]";
  if (value instanceof SecretValue) return "[REDACTED]";
  if (value instanceof Error) {
    return sanitizePersistenceValue(value);
  }
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redactSecrets(childValue, childKey),
      ]),
    );
  }
  return value;
}
