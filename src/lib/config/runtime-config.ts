import { z } from "zod";
import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import {
  adjacencyGraphs,
  dictionary as commonDictionary,
} from "@zxcvbn-ts/language-common";
import { ConfigurationError } from "@/lib/commands/errors";

const booleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

const optionalSecret = z.string().min(16).optional();
const PRODUCTION_WEBHOOK_SECRET_BYTES = 32;
const PRODUCTION_WEBHOOK_SECRET_LENGTH = 43;
const BASE64URL_UNPADDED = /^[A-Za-z0-9_-]{43}$/;
const MINIMUM_SECRET_GUESSES_LOG10 = 40;
const PROJECT_SECRET_DICTIONARY = Object.freeze([
  "ficos",
  "webhook",
  "production",
  "secret",
  "key",
  "twilio",
  "openai",
  "agencyzoom",
  "farmers",
  "district76",
  "milestone",
]);
const secretStrengthEstimator = new ZxcvbnFactory({
  dictionary: {
    ...commonDictionary,
    "ficos-deployment": [...PROJECT_SECRET_DICTIONARY],
  },
  graphs: adjacencyGraphs,
  useLevenshteinDistance: true,
});
const KNOWN_SECRET_BYTE_SEQUENCES = [
  "change-me",
  "changeme",
  "set-via-secret-manager",
  "replace-me",
  "example",
  "test-secret",
  "development-secret",
  "password",
  "0123456789abcdef",
] as const;

function hasShortBytePeriod(value: Buffer): boolean {
  for (let period = 1; period <= 8; period += 1) {
    if (
      value.every((byte, index) => byte === value[index % period]) &&
      value.length > period
    ) {
      return true;
    }
  }
  return false;
}

function isSequential(value: Buffer, direction: 1 | -1): boolean {
  return value.every(
    (byte, index) =>
      index === 0 || byte === (value[index - 1]! + direction + 256) % 256,
  );
}

function containsKnownByteSequence(value: Buffer): boolean {
  const text = value.toString("utf8").toLowerCase();
  return KNOWN_SECRET_BYTE_SEQUENCES.some((candidate) =>
    text.includes(candidate),
  );
}

function decodeCanonicalProductionWebhookSecret(
  value: string,
): Buffer | undefined {
  if (
    value.length !== PRODUCTION_WEBHOOK_SECRET_LENGTH ||
    value !== value.trim() ||
    !BASE64URL_UNPADDED.test(value)
  ) {
    return undefined;
  }
  const strength = secretStrengthEstimator.check(value, [
    ...PROJECT_SECRET_DICTIONARY,
  ]);
  if (
    strength.score !== 4 ||
    strength.guessesLog10 < MINIMUM_SECRET_GUESSES_LOG10
  ) {
    return undefined;
  }
  const decoded = Buffer.from(value, "base64url");
  if (
    decoded.length !== PRODUCTION_WEBHOOK_SECRET_BYTES ||
    decoded.toString("base64url") !== value
  ) {
    return undefined;
  }
  const half = decoded.length / 2;
  const firstHalf = decoded.subarray(0, half);
  const secondHalf = decoded.subarray(half);
  const mirroredFirstHalf = Buffer.from(firstHalf).reverse();
  if (
    new Set(decoded).size < 16 ||
    hasShortBytePeriod(decoded) ||
    isSequential(decoded, 1) ||
    isSequential(decoded, -1) ||
    firstHalf.equals(secondHalf) ||
    mirroredFirstHalf.equals(secondHalf) ||
    containsKnownByteSequence(decoded)
  ) {
    return undefined;
  }
  return decoded;
}

export function isStrongProductionWebhookSecret(value: string): boolean {
  return decodeCanonicalProductionWebhookSecret(value) !== undefined;
}

export function decodeProductionWebhookSecret(value: string): Buffer {
  const decoded = decodeCanonicalProductionWebhookSecret(value);
  if (!decoded) {
    throw new ConfigurationError(
      "Production webhook secret material is invalid.",
    );
  }
  return Buffer.from(decoded);
}

const runtimeConfigSchema = z
  .object({
    APP_ENV: z.enum(["development", "test", "production"]),
    NODE_ENV: z.enum(["development", "test", "production"]).optional(),
    DATABASE_URL: z.string().min(1),
    PROVIDER_MODE: z.literal("simulation").default("simulation"),
    LOG_LEVEL: z
      .enum(["debug", "info", "warn", "error", "fatal"])
      .default("info"),
    ENABLE_DEV_ACCESS_GATE: booleanString,
    DEV_ACCESS_CODE: z.string().min(8),
    DEV_SESSION_SECRET: z.string().min(32),
    DEV_USER_EMAIL: z.email(),
    MAX_WEBHOOK_PAYLOAD_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .max(10_000_000)
      .default(1_000_000),
    WEBHOOK_TOLERANCE_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .max(3600)
      .default(300),
    WEBHOOK_VERIFIER_ID: z.literal("ficos.crm.hmac-sha256"),
    WEBHOOK_VERIFIER_CONFIG_VERSION: z.string().regex(/^[A-Za-z0-9._-]{1,50}$/),
    JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(25).default(5),
    JOB_BASE_BACKOFF_MS: z.coerce
      .number()
      .int()
      .positive()
      .max(3_600_000)
      .default(1000),
    SHUTDOWN_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .max(120_000)
      .default(15_000),
    OPENAI_API_KEY: optionalSecret,
    TWILIO_ACCOUNT_SID: optionalSecret,
    TWILIO_AUTH_TOKEN: optionalSecret,
    AGENCYZOOM_API_KEY: optionalSecret,
    JWT_SIGNING_SECRET: z.string().min(32).optional(),
    WEBHOOK_SIGNING_SECRET: z.string().optional(),
    WEBHOOK_SIGNING_SECRET_FILE: z.string().min(1).optional(),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV && value.NODE_ENV !== value.APP_ENV) {
      context.addIssue({
        code: "custom",
        path: ["APP_ENV"],
        message: `APP_ENV must match NODE_ENV when NODE_ENV is set (${value.NODE_ENV}).`,
      });
    }
    if (
      Boolean(value.TWILIO_ACCOUNT_SID) !== Boolean(value.TWILIO_AUTH_TOKEN)
    ) {
      context.addIssue({
        code: "custom",
        path: ["TWILIO_ACCOUNT_SID"],
        message:
          "Twilio account SID and auth token must be configured together.",
      });
    }
    if (value.APP_ENV === "production" && value.ENABLE_DEV_ACCESS_GATE) {
      context.addIssue({
        code: "custom",
        path: ["ENABLE_DEV_ACCESS_GATE"],
        message: "The development access gate must be disabled in production.",
      });
    }
    if (value.APP_ENV === "production" && !value.JWT_SIGNING_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["JWT_SIGNING_SECRET"],
        message: "JWT signing secret is required in production.",
      });
    }
    if (value.APP_ENV === "production" && value.WEBHOOK_SIGNING_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["WEBHOOK_SIGNING_SECRET"],
        message:
          "Inline webhook signing secrets are not accepted in production.",
      });
    }
    if (value.APP_ENV === "production" && !value.WEBHOOK_SIGNING_SECRET_FILE) {
      context.addIssue({
        code: "custom",
        path: ["WEBHOOK_SIGNING_SECRET_FILE"],
        message: "A protected webhook signing secret file is required.",
      });
    }
  });

type ParsedRuntimeConfig = z.infer<typeof runtimeConfigSchema>;
export type RuntimeConfig = Omit<ParsedRuntimeConfig, "WEBHOOK_SIGNING_SECRET">;

let cachedConfig: RuntimeConfig | undefined;

export function validateRuntimeConfig(
  input: Record<string, string | undefined>,
): RuntimeConfig {
  const result = runtimeConfigSchema.safeParse(input);
  if (!result.success) {
    throw new ConfigurationError("Runtime configuration validation failed.", {
      issues: result.error.issues.map(({ path, message }) => ({
        path: path.join("."),
        message,
      })),
    });
  }
  const { WEBHOOK_SIGNING_SECRET: _webhookSecret, ...runtime } = result.data;
  void _webhookSecret;
  return Object.freeze(runtime);
}

export function getRuntimeConfig(): RuntimeConfig {
  cachedConfig ??= validateRuntimeConfig(process.env);
  return cachedConfig;
}

export function resetRuntimeConfigForTests(): void {
  cachedConfig = undefined;
}
