import { randomBytes } from "node:crypto";
import {
  chmod,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ConfigurationError,
  FicosError,
  RetryableError,
  ValidationError,
} from "@/lib/commands/errors";
import {
  decodeProductionWebhookSecret,
  isStrongProductionWebhookSecret,
  validateRuntimeConfig,
} from "@/lib/config/runtime-config";
import {
  createCorrelationIds,
  runWithCorrelation,
} from "@/lib/observability/correlation";
import {
  LOG_EVENTS,
  sanitizeLogText,
  sanitizeLogValue,
  StructuredLogger,
  type LogRecord,
} from "@/lib/observability/logger";
import {
  maskEmail,
  maskPhone,
  redactPii,
  sanitizeTranscript,
} from "@/lib/privacy/pii";
import {
  sanitizePersistenceValue,
  serializePersistenceSafeFailure,
} from "@/lib/privacy/persistence-sanitizer";
import { ProviderError } from "@/lib/providers/shared";
import { constantTimeEqual } from "@/lib/security/constant-time";
import { secureId, secureToken } from "@/lib/security/ids";
import { loadProductionWebhookSecretFile } from "@/lib/security/production-secret-file";
import {
  assertPayloadSize,
  normalizeText,
  validateRequest,
} from "@/lib/security/request-validation";
import {
  loadCredentialVault,
  redactSecrets,
  SecretValue,
} from "@/lib/security/secrets";
import { z } from "zod";
import { deriveVerifierConfigurationFingerprint } from "@/lib/webhooks/webhook-framework";
import { signWebhookPayload } from "@/lib/webhooks/webhook-framework";

const validEnvironment = {
  APP_ENV: "development",
  DATABASE_URL: "file:./prisma/test.db",
  PROVIDER_MODE: "simulation",
  LOG_LEVEL: "debug",
  ENABLE_DEV_ACCESS_GATE: "true",
  DEV_ACCESS_CODE: "local-code",
  DEV_SESSION_SECRET: "12345678901234567890123456789012",
  DEV_USER_EMAIL: "dev.owner@ficos.example",
  WEBHOOK_VERIFIER_ID: "ficos.crm.hmac-sha256",
  WEBHOOK_VERIFIER_CONFIG_VERSION: "1",
} as const;
const productionWebhookSecret = randomBytes(32).toString("base64url");
const alternateWebhookSecret = randomBytes(32).toString("base64url");

describe("production runtime configuration", () => {
  it("parses deterministic development defaults", () => {
    const config = validateRuntimeConfig(validEnvironment);
    expect(config.APP_ENV).toBe("development");
    expect(config.JOB_MAX_ATTEMPTS).toBe(5);
    expect(config.PROVIDER_MODE).toBe("simulation");
  });
  it("parses the isolated test environment", () => {
    expect(
      validateRuntimeConfig({ ...validEnvironment, APP_ENV: "test" }).APP_ENV,
    ).toBe("test");
  });
  it("rejects non-simulation provider mode", () => {
    expect(() =>
      validateRuntimeConfig({ ...validEnvironment, PROVIDER_MODE: "live" }),
    ).toThrow(ConfigurationError);
  });
  it("requires paired Twilio credentials", () => {
    expect(() =>
      validateRuntimeConfig({
        ...validEnvironment,
        TWILIO_ACCOUNT_SID: "AC1234567890123456",
      }),
    ).toThrow(ConfigurationError);
  });
  it("rejects the development gate in production", () => {
    expect(() =>
      validateRuntimeConfig({ ...validEnvironment, APP_ENV: "production" }),
    ).toThrow(ConfigurationError);
  });
  it("accepts production only with the gate disabled and signing secrets", () => {
    const config = validateRuntimeConfig({
      ...validEnvironment,
      APP_ENV: "production",
      ENABLE_DEV_ACCESS_GATE: "false",
      JWT_SIGNING_SECRET: "j".repeat(32),
      WEBHOOK_SIGNING_SECRET_FILE: "/protected/ficos-webhook.secret",
    });
    expect(config.APP_ENV).toBe("production");
  });
  it("rejects excessive operational limits", () => {
    expect(() =>
      validateRuntimeConfig({ ...validEnvironment, JOB_MAX_ATTEMPTS: "200" }),
    ).toThrow(ConfigurationError);
  });
  it("fails closed when APP_ENV is missing", () => {
    const missingAppEnvironment = Object.fromEntries(
      Object.entries(validEnvironment).filter(([key]) => key !== "APP_ENV"),
    );
    expect(() => validateRuntimeConfig(missingAppEnvironment)).toThrow(
      ConfigurationError,
    );
  });
  it("rejects an invalid APP_ENV", () => {
    expect(() =>
      validateRuntimeConfig({ ...validEnvironment, APP_ENV: "staging" }),
    ).toThrow(ConfigurationError);
  });
  it("rejects production NODE_ENV with a non-production APP_ENV", () => {
    expect(() =>
      validateRuntimeConfig({
        ...validEnvironment,
        NODE_ENV: "production",
      }),
    ).toThrow(ConfigurationError);
  });
  it("accepts a matched explicit test environment", () => {
    expect(
      validateRuntimeConfig({
        ...validEnvironment,
        APP_ENV: "test",
        NODE_ENV: "test",
      }).APP_ENV,
    ).toBe("test");
  });
  it("requires an explicitly approved verifier identity and version", () => {
    const missingVerifier = Object.fromEntries(
      Object.entries(validEnvironment).filter(
        ([key]) => key !== "WEBHOOK_VERIFIER_ID",
      ),
    );
    expect(() => validateRuntimeConfig(missingVerifier)).toThrow(
      ConfigurationError,
    );
    expect(() =>
      validateRuntimeConfig({
        ...validEnvironment,
        WEBHOOK_VERIFIER_ID: "attacker.custom.verifier",
      }),
    ).toThrow(ConfigurationError);
    expect(() =>
      validateRuntimeConfig({
        ...validEnvironment,
        WEBHOOK_VERIFIER_CONFIG_VERSION: "invalid version",
      }),
    ).toThrow(ConfigurationError);
  });
  it("generic validation cannot issue production verifier provenance", () => {
    const validated = validateRuntimeConfig({
      ...validEnvironment,
      APP_ENV: "production",
      ENABLE_DEV_ACCESS_GATE: "false",
      JWT_SIGNING_SECRET: "j".repeat(32),
      WEBHOOK_SIGNING_SECRET_FILE: "/protected/ficos-webhook.secret",
    });
    expect(validated).not.toHaveProperty("WEBHOOK_SIGNING_SECRET");
    expect(validated).not.toHaveProperty("configurationFingerprint");
  });
  it("changes the approved fingerprint when the environment secret changes", () => {
    const base = {
      verifierId: "ficos.crm.hmac-sha256",
      configVersion: "1",
      provider: "CRM" as const,
      toleranceSeconds: 300,
      maximumPayloadBytes: 1_000_000,
    };
    expect(
      deriveVerifierConfigurationFingerprint({
        ...base,
        secret: decodeProductionWebhookSecret(productionWebhookSecret),
      }),
    ).not.toBe(
      deriveVerifierConfigurationFingerprint({
        ...base,
        secret: decodeProductionWebhookSecret(alternateWebhookSecret),
      }),
    );
  });
  it.each([
    "0123456789abcdef0123456789abcdef",
    "password-password-password-1234567890!",
    "correct_horse_battery_staple_key_material_A",
    "this_is_a_human_created_secret_string_0000A",
    "farmers_webhook_production_secret_key_0000A",
    "w".repeat(32),
    "x".repeat(32),
    "0".repeat(32),
    "1".repeat(32),
    "ab".repeat(16),
    "abcd".repeat(8),
    " ".repeat(32),
    ` ${productionWebhookSecret}`,
    `${productionWebhookSecret} `,
    "change-me".padEnd(32, "0"),
    "changeme".padEnd(32, "0"),
    "set-via-secret-manager-in-production",
    "replace-me".padEnd(32, "0"),
    "example".padEnd(32, "0"),
    "test-secret".padEnd(32, "0"),
    "development-secret".padEnd(32, "0"),
  ])("rejects weak production webhook secret material", (secret) => {
    expect(isStrongProductionWebhookSecret(secret)).toBe(false);
    expect(() =>
      validateRuntimeConfig({
        ...validEnvironment,
        APP_ENV: "production",
        NODE_ENV: "production",
        ENABLE_DEV_ACCESS_GATE: "false",
        JWT_SIGNING_SECRET: "j".repeat(32),
        WEBHOOK_SIGNING_SECRET: secret,
      }),
    ).toThrow("Runtime configuration validation failed.");
  });
  it("accepts multiple canonical machine-generated Base64URL secrets", () => {
    for (const secret of Array.from({ length: 8 }, () =>
      randomBytes(32).toString("base64url"),
    )) {
      expect(isStrongProductionWebhookSecret(secret)).toBe(true);
      expect(decodeProductionWebhookSecret(secret)).toHaveLength(32);
    }
  });
  it("uses decoded secret bytes for production HMAC material", () => {
    const bytes = randomBytes(32);
    const encoded = bytes.toString("base64url");
    const timestamp = 1_700_000_000;
    const payload = '{"eventId":"decoded-byte-contract"}';
    expect(
      signWebhookPayload(
        decodeProductionWebhookSecret(encoded),
        timestamp,
        payload,
      ),
    ).toBe(signWebhookPayload(bytes, timestamp, payload));
    expect(signWebhookPayload(encoded, timestamp, payload)).not.toBe(
      signWebhookPayload(bytes, timestamp, payload),
    );
  });
  it("rejects malformed encodings and predictable decoded byte material", () => {
    const ascending = Buffer.from(
      Array.from({ length: 32 }, (_, index) => index),
    );
    const descending = Buffer.from(
      Array.from({ length: 32 }, (_, index) => 255 - index),
    );
    const half = randomBytes(16);
    const duplicated = Buffer.concat([half, half]);
    const mirrored = Buffer.concat([half, Buffer.from(half).reverse()]);
    const knownPlaceholder = Buffer.alloc(32);
    knownPlaceholder.write("test-secret");
    const canonical = randomBytes(32).toString("base64url");
    const alphabet =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const lastIndex = alphabet.indexOf(canonical.at(-1)!);
    const nonCanonical = `${canonical.slice(0, -1)}${alphabet[lastIndex + 1]}`;
    for (const secret of [
      Buffer.alloc(32, 0x41).toString("base64url"),
      Buffer.from(
        Array.from(
          { length: 32 },
          (_, index) => [0x10, 0x20, 0x30, 0x40][index % 4],
        ),
      ).toString("base64url"),
      ascending.toString("base64url"),
      descending.toString("base64url"),
      duplicated.toString("base64url"),
      mirrored.toString("base64url"),
      knownPlaceholder.toString("base64url"),
      randomBytes(31).toString("base64url"),
      randomBytes(33).toString("base64url"),
      `${canonical}=`,
      ` ${canonical}`,
      `${canonical} `,
      `${canonical.slice(0, -1)}+`,
      nonCanonical,
    ]) {
      expect(isStrongProductionWebhookSecret(secret)).toBe(false);
      expect(() => decodeProductionWebhookSecret(secret)).toThrow(
        "Production webhook secret material is invalid.",
      );
    }
  });
  it("does not echo rejected secret material in validation errors", () => {
    const secret = "development-secret-never-echo-this-value";
    try {
      validateRuntimeConfig({
        ...validEnvironment,
        APP_ENV: "production",
        NODE_ENV: "production",
        ENABLE_DEV_ACCESS_GATE: "false",
        JWT_SIGNING_SECRET: "j".repeat(32),
        WEBHOOK_SIGNING_SECRET: secret,
      });
      throw new Error("Expected configuration rejection.");
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain(secret);
      expect(error).toBeInstanceOf(ConfigurationError);
    }
  });
  it("rejects direct inline production webhook secrets", () => {
    expect(() =>
      validateRuntimeConfig({
        ...validEnvironment,
        APP_ENV: "production",
        NODE_ENV: "production",
        ENABLE_DEV_ACCESS_GATE: "false",
        JWT_SIGNING_SECRET: "j".repeat(32),
        WEBHOOK_SIGNING_SECRET: productionWebhookSecret,
        WEBHOOK_SIGNING_SECRET_FILE: "/protected/ficos-webhook.secret",
      }),
    ).toThrow("Runtime configuration validation failed.");
  });
  it("loads only a protected service-owned webhook secret file", async () => {
    const directory = await realpath(
      await mkdtemp(path.join(tmpdir(), "ficos-secret-")),
    );
    const file = path.join(directory, "webhook.secret");
    const linked = path.join(directory, "linked.secret");
    try {
      await chmod(directory, 0o700);
      await writeFile(file, `${productionWebhookSecret}\n`, { mode: 0o600 });
      expect(loadProductionWebhookSecretFile(file)).toEqual(
        decodeProductionWebhookSecret(productionWebhookSecret),
      );
      await symlink(file, linked);
      expect(() => loadProductionWebhookSecretFile(linked)).toThrow(
        "Production webhook secret-file validation failed.",
      );
      await chmod(file, 0o660);
      expect(() => loadProductionWebhookSecretFile(file)).toThrow(
        "Production webhook secret-file validation failed.",
      );
      await chmod(file, 0o600);
      await chmod(directory, 0o770);
      expect(() => loadProductionWebhookSecretFile(file)).toThrow(
        "Production webhook secret-file validation failed.",
      );
      await chmod(directory, 0o700);
      const uid = process.getuid!();
      const getuid = vi.spyOn(process, "getuid").mockReturnValue(uid + 1);
      expect(() => loadProductionWebhookSecretFile(file)).toThrow(
        "Production webhook secret-file validation failed.",
      );
      getuid.mockRestore();
    } finally {
      await chmod(directory, 0o700).catch(() => undefined);
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("credential isolation and redaction", () => {
  it("never stringifies secret values", () => {
    const value = new SecretValue("sensitive");
    expect(String(value)).toBe("[REDACTED]");
    expect(JSON.stringify({ value })).not.toContain("sensitive");
  });
  it("requires explicit reveal for credential use", () => {
    expect(new SecretValue("needed-by-adapter").reveal()).toBe(
      "needed-by-adapter",
    );
  });
  it("loads future credentials through one vault", () => {
    const vault = loadCredentialVault(
      validateRuntimeConfig({
        ...validEnvironment,
        OPENAI_API_KEY: "future-openai-key-value",
      }),
    );
    expect(vault.openAiApiKey?.reveal()).toBe("future-openai-key-value");
  });
  it("redacts nested secret-shaped keys", () => {
    expect(
      redactSecrets({ nested: { authToken: "do-not-log", ok: "visible" } }),
    ).toEqual({
      nested: { authToken: "[REDACTED]", ok: "visible" },
    });
  });
});

describe("privacy utilities", () => {
  it("masks an email", () =>
    expect(maskEmail("jane@example.test")).toBe("j***@example.test"));
  it("masks a phone number", () =>
    expect(maskPhone("(214) 555-0199")).toBe("***-***-0199"));
  it("redacts PII fields recursively", () => {
    expect(
      redactPii({ lead: { email: "jane@example.test", status: "NEW" } }),
    ).toEqual({
      lead: { email: "[REDACTED_PII]", status: "NEW" },
    });
  });
  it("sanitizes transcript email and phone content", () => {
    expect(
      sanitizeTranscript("Email jane@example.test or call 214-555-0199"),
    ).toBe("Email [EMAIL] or call [PHONE]");
  });
  it("sanitizes social security number patterns", () => {
    expect(sanitizeTranscript("value 123-45-6789")).toBe("value [SSN]");
  });
});

describe("security utilities", () => {
  it("creates prefixed secure IDs", () =>
    expect(secureId("req")).toMatch(/^req_[0-9a-f-]{36}$/));
  it("creates high-entropy URL-safe tokens", () =>
    expect(secureToken(32)).toMatch(/^[A-Za-z0-9_-]{40,}$/));
  it("rejects unsafe token sizes", () =>
    expect(() => secureToken(4)).toThrow(RangeError));
  it("compares equal values in constant time", () =>
    expect(constantTimeEqual("same", "same")).toBe(true));
  it("rejects unequal values of different lengths safely", () =>
    expect(constantTimeEqual("short", "much longer")).toBe(false));
  it("enforces payload byte limits", () =>
    expect(() => assertPayloadSize("12345", 4)).toThrow(ValidationError));
  it("normalizes input text and removes nulls", () =>
    expect(normalizeText("  A\u0000B  ")).toBe("AB"));
  it("validates request schemas through the unified error hierarchy", () => {
    expect(() =>
      validateRequest(z.object({ id: z.string() }), { id: 1 }),
    ).toThrow(ValidationError);
  });
});

describe("correlation and structured logging", () => {
  it("creates all three correlation identifiers", () => {
    const ids = createCorrelationIds();
    expect(ids.requestId).toMatch(/^req_/);
    expect(ids.conversationId).toMatch(/^conv_/);
    expect(ids.traceId).toMatch(/^trace_/);
  });
  it("preserves supplied identifiers", () => {
    expect(createCorrelationIds({ requestId: "req-fixed" }).requestId).toBe(
      "req-fixed",
    );
  });
  it("propagates correlation through async-local context", () => {
    const records: LogRecord[] = [];
    runWithCorrelation(
      { requestId: "req-1", conversationId: "conv-1", traceId: "trace-1" },
      () =>
        new StructuredLogger("test", "debug", (record) =>
          records.push(record),
        ).info(LOG_EVENTS.SERVER_READY),
    );
    expect(records[0]).toMatchObject({
      requestId: "req-1",
      conversationId: "conv-1",
      traceId: "trace-1",
    });
  });
  it("merges explicit correlation values over ambient values", () => {
    runWithCorrelation(
      {
        requestId: "req-ambient",
        conversationId: "conv-ambient",
        traceId: "trace-ambient",
      },
      () => {
        expect(createCorrelationIds({ requestId: "req-explicit" })).toEqual({
          requestId: "req-explicit",
          conversationId: "conv-ambient",
          traceId: "trace-ambient",
        });
      },
    );
  });
  it("filters logs below the configured level", () => {
    const records: LogRecord[] = [];
    const logger = new StructuredLogger("test", "warn", (record) =>
      records.push(record),
    );
    logger.info(LOG_EVENTS.SERVER_READY);
    logger.error(LOG_EVENTS.BOOTSTRAP_FAILED);
    expect(records.map((record) => record.message)).toEqual([
      LOG_EVENTS.BOOTSTRAP_FAILED,
    ]);
  });
  it("redacts credentials and PII from structured data", () => {
    const records: LogRecord[] = [];
    new StructuredLogger("test", "debug", (record) =>
      records.push(record),
    ).info(LOG_EVENTS.SERVER_READY, {
      apiKey: "secret",
      email: "jane@example.test",
    });
    expect(records[0]?.data).toEqual({
      apiKey: "[REDACTED_SENSITIVE_TEXT]",
      email: "[REDACTED_SENSITIVE_TEXT]",
    });
  });
  it("redacts secrets and PII from the free-form log message", () => {
    const records: LogRecord[] = [];
    new StructuredLogger("test", "debug", (record) =>
      records.push(record),
    ).warn(
      "Authorization: Bearer abc.def.secret email jane@example.test phone 214-555-0199 SSN 123-45-6789 api_key=sk-secretvalue123" as never,
      undefined,
    );
    expect(records[0]?.message).not.toMatch(
      /abc\.def|jane@example|214-555|123-45|secretvalue/,
    );
  });
  it("redacts credential-bearing URLs in free-form log messages", () => {
    const records: LogRecord[] = [];
    new StructuredLogger("test", "debug", (record) =>
      records.push(record),
    ).error(
      "Provider failed at https://user:pass@example.test/callback?signature=raw-secret&safe=kept" as never,
      undefined,
    );
    expect(records[0]?.message).toBe("UNAPPROVED_LOG_EVENT");
  });
  it("redacts arbitrary root log messages and root data", () => {
    const records: LogRecord[] = [];
    new StructuredLogger("test", "debug", (record) =>
      records.push(record),
    ).error("Customer reports a private cancer diagnosis" as never, [
      "private provider response",
      19840712,
      78701,
    ]);
    expect(records[0]).toMatchObject({
      message: "UNAPPROVED_LOG_EVENT",
      data: [
        "[REDACTED_SENSITIVE_TEXT]",
        "[REDACTED_NUMERIC_VALUE]",
        "[REDACTED_NUMERIC_VALUE]",
      ],
    });
  });
  it.each([
    "SSN_123-45-6789",
    "PRIVATE_MEDICAL_DIAGNOSIS",
    "CUSTOMER_HAS_CANCER",
    "ACCOUNT_123456789",
    `RUNTIME_${Date.now()}`,
  ])("rejects unregistered event-shaped root text", (value) => {
    expect(sanitizeLogText(value)).toBe("UNAPPROVED_LOG_EVENT");
    const records: LogRecord[] = [];
    new StructuredLogger("test", "debug", (record) =>
      records.push(record),
    ).error(value as never);
    expect(records[0]?.message).toBe("UNAPPROVED_LOG_EVENT");
    expect(JSON.stringify(records[0])).not.toContain(value);
  });
  it("keeps the closed event registry immutable at runtime", () => {
    expect(Object.isFrozen(LOG_EVENTS)).toBe(true);
    expect(() => {
      (LOG_EVENTS as Record<string, string>).MALICIOUS =
        "PRIVATE_MEDICAL_DIAGNOSIS";
    }).toThrow();
    expect(sanitizeLogText("PRIVATE_MEDICAL_DIAGNOSIS")).toBe(
      "UNAPPROVED_LOG_EVENT",
    );
    expect(sanitizeLogText(LOG_EVENTS.SERVER_READY)).toBe(
      LOG_EVENTS.SERVER_READY,
    );
  });
  it("lets sensitive parent context override operational-looking child keys", () => {
    expect(
      sanitizeLogValue({
        providerPayload: {
          status: "CUSTOMER_HAS_CANCER",
          id: "john-smith-dob-1984-07-12",
          code: "ACCOUNT_123456789",
          type: "PRIVATE_PROVIDER_TEXT",
        },
        response: { statusText: "Private medical response" },
        status: "FAILED",
        attemptCount: 2,
      }),
    ).toEqual({
      providerPayload: {
        status: "[REDACTED_SENSITIVE_TEXT]",
        id: "[REDACTED_SENSITIVE_TEXT]",
        code: "[REDACTED_SENSITIVE_TEXT]",
        type: "[REDACTED_SENSITIVE_TEXT]",
      },
      response: { statusText: "[REDACTED_SENSITIVE_TEXT]" },
      status: "FAILED",
      attemptCount: 2,
    });
  });
  it("maps malicious error names and properties without invoking getters", () => {
    const error = new Error("private customer message");
    error.name = "PRIVATE_MEDICAL_DIAGNOSIS";
    Object.defineProperty(error, "code", {
      enumerable: true,
      value: "ACCOUNT_123456789",
    });
    Object.defineProperty(error, "dangerous", {
      enumerable: true,
      get() {
        throw new Error("credential-url=https://user:pass@example.test");
      },
    });
    const inherited = Object.create(error) as Error & { inherited: string };
    inherited.inherited = "PRIVATE_INHERITED_VALUE";
    const sanitized = sanitizeLogValue(inherited);
    expect(sanitized).toMatchObject({
      errorClass: "UNKNOWN_ERROR_CLASS",
      message: "[REDACTED_ERROR_MESSAGE]",
      inherited: "[REDACTED_SENSITIVE_TEXT]",
    });
    const direct = JSON.stringify(sanitizeLogValue(error));
    expect(direct).not.toMatch(
      /PRIVATE_MEDICAL_DIAGNOSIS|ACCOUNT_123456789|credential-url|user:pass/,
    );
    expect(direct).toContain("[REDACTED_SENSITIVE_TEXT]");
  });
  it("redacts numeric PII and preserves only allowlisted operational metadata", () => {
    expect(
      sanitizeLogValue({
        dateOfBirth: 19840712,
        dob: 19840712,
        postalCode: 78701,
        zipCode: 78701,
        phoneNumber: 5125550100,
        driverLicense: 12345678,
        medical: 123456,
        accountNumber: 99887766,
        policyNumber: 123456789,
        vin: 12345678901234567n,
        statements: ["private statement", "private provider response"],
        nested: { unknownNumber: 42, unknownText: "private" },
        requestId: "req-safe",
        status: "FAILED",
        attemptCount: 2,
        durationMs: 150,
        count: 3,
        timestamp: "2026-07-28T12:00:00.000Z",
        retryable: true,
      }),
    ).toEqual({
      dateOfBirth: "[REDACTED_NUMERIC_VALUE]",
      dob: "[REDACTED_NUMERIC_VALUE]",
      postalCode: "[REDACTED_NUMERIC_VALUE]",
      zipCode: "[REDACTED_NUMERIC_VALUE]",
      phoneNumber: "[REDACTED_NUMERIC_VALUE]",
      driverLicense: "[REDACTED_NUMERIC_VALUE]",
      medical: "[REDACTED_NUMERIC_VALUE]",
      accountNumber: "[REDACTED_NUMERIC_VALUE]",
      policyNumber: "[REDACTED_NUMERIC_VALUE]",
      vin: "[REDACTED_NUMERIC_VALUE]",
      statements: ["[REDACTED_SENSITIVE_TEXT]", "[REDACTED_SENSITIVE_TEXT]"],
      nested: {
        unknownNumber: "[REDACTED_NUMERIC_VALUE]",
        unknownText: "[REDACTED_SENSITIVE_TEXT]",
      },
      requestId: "req-safe",
      status: "FAILED",
      attemptCount: 2,
      durationMs: 150,
      count: 3,
      timestamp: "2026-07-28T12:00:00.000Z",
      retryable: true,
    });
  });
  it("redacts sensitive customer utterances completely", () => {
    expect(
      sanitizeLogValue({ customerUtterance: "My private circumstances" }),
    ).toEqual({ customerUtterance: "[REDACTED_SENSITIVE_TEXT]" });
  });
  it("redacts medical, financial, and otherwise unstructured customer text", () => {
    expect(
      sanitizeLogValue({
        medical: "I have a private diagnosis with no recognizable identifier",
        financial: "My checking account has been overdrawn recently",
        customerMessage: "A private family circumstance should not be logged",
      }),
    ).toEqual({
      medical: "[REDACTED_SENSITIVE_TEXT]",
      financial: "[REDACTED_SENSITIVE_TEXT]",
      customerMessage: "[REDACTED_SENSITIVE_TEXT]",
    });
  });
  it("redacts transcript arrays and nested provider payload text", () => {
    expect(
      sanitizeLogValue({
        providerPayload: {
          provider: "simulation",
          status: "FAILED",
          transcript: [
            { speaker: "customer", utterance: "Entirely private words" },
          ],
          body: { customerText: "More private words" },
        },
      }),
    ).toEqual({
      providerPayload: {
        provider: "[REDACTED_SENSITIVE_TEXT]",
        status: "[REDACTED_SENSITIVE_TEXT]",
        transcript: [
          {
            speaker: "[REDACTED_SENSITIVE_TEXT]",
            utterance: "[REDACTED_SENSITIVE_TEXT]",
          },
        ],
        body: { customerText: "[REDACTED_SENSITIVE_TEXT]" },
      },
    });
  });
  it("sanitizes nested errors and causes without mutating them", () => {
    const cause = new Error("Bearer nested-secret-token jane@example.test");
    const error = new Error("Call 214-555-0199", { cause });
    Object.assign(error, {
      providerResponse: "api_key=provider-secret-value",
      metadata: { ssn: "123-45-6789" },
    });
    const sanitized = sanitizeLogValue(error);
    expect(JSON.stringify(sanitized)).not.toMatch(
      /nested-secret|jane@example|214-555|provider-secret|123-45/,
    );
    expect(error.message).toBe("Call 214-555-0199");
    expect(cause.message).toContain("nested-secret");
  });
  it("bounds cyclic error causes and oversized free-form text", () => {
    const cyclic = new Error("Private provider failure");
    Object.assign(cyclic, {
      cause: cyclic,
      providerResponse: "x".repeat(10_000),
    });
    expect(sanitizeLogValue(cyclic)).toEqual({
      errorClass: "UNKNOWN_ERROR_CLASS",
      message: "[REDACTED_ERROR_MESSAGE]",
      cause: "[CIRCULAR]",
      providerResponse: "[REDACTED_SENSITIVE_TEXT]",
    });
  });
  it("sanitizes every FicosError field while preserving safe classification", () => {
    const cause = new Error("Bearer cause-secret customer diagnosis");
    const error = new ProviderError(
      "TIMEOUT",
      "Customer jane@example.test described private medical history",
      "SAFE_WITH_BACKOFF",
      {
        providerResponse: "account=123-45-6789 secret=provider-secret",
        requestId: "req-safe",
      },
    );
    Object.defineProperty(error, "cause", { value: cause, enumerable: true });
    const sanitized = sanitizeLogValue(error);
    const serialized = JSON.stringify(sanitized);
    expect(sanitized).toMatchObject({
      errorClass: "ProviderError",
      machineCode: "PROVIDER_TIMEOUT",
      recoverability: "RETRYABLE",
      details: { requestId: "[REDACTED_SENSITIVE_TEXT]" },
      humanDescription: "[REDACTED_SENSITIVE_TEXT]",
    });
    expect(serialized).not.toMatch(
      /jane@example|medical history|123-45|provider-secret|cause-secret/,
    );
    expect(error.humanDescription).toContain("private medical history");
  });
  it("bounds cycles in structured log data", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(sanitizeLogValue(cyclic)).toEqual({ self: "[CIRCULAR]" });
  });
});

describe("persistence-safe serialization", () => {
  it("redacts root primitives, primitive arrays, and non-string PII in durable contexts", () => {
    expect(
      sanitizePersistenceValue("customer described private medical history", {
        context: "job",
      }),
    ).toBe("[REDACTED_SENSITIVE_TEXT]");
    expect(sanitizePersistenceValue(78701, { context: "provider" })).toBe(
      "[REDACTED_NUMERIC_VALUE]",
    );
    expect(
      sanitizePersistenceValue(["customer one", "customer two"], {
        context: "trace",
      }),
    ).toEqual(["[REDACTED_SENSITIVE_TEXT]", "[REDACTED_SENSITIVE_TEXT]"]);
    const result = sanitizePersistenceValue(
      {
        dateOfBirth: 19840712,
        postalCode: 78701,
        driverLicense: 12345678,
        phoneNumber: 5125550100,
        vin: "1HGCM82633A004352",
        unknownNumber: 8675309,
        unknownFlag: true,
        accountNumber: 1234567890123456n,
      },
      { context: "provider" },
    );
    expect(result).toEqual({
      dateOfBirth: "[REDACTED_NUMERIC_VALUE]",
      postalCode: "[REDACTED]",
      driverLicense: "[REDACTED_NUMERIC_VALUE]",
      phoneNumber: "[REDACTED_NUMERIC_VALUE]",
      vin: "[REDACTED_SENSITIVE_TEXT]",
      unknownNumber: "[REDACTED_NUMERIC_VALUE]",
      unknownFlag: "[REDACTED_BOOLEAN_VALUE]",
      accountNumber: "[REDACTED_NUMERIC_VALUE]",
    });
    expect(() => JSON.stringify(result)).not.toThrow();
  });
  it("preserves a root operational identifier only through the explicit allowlist", () => {
    expect(
      sanitizePersistenceValue("internal_record_123", {
        context: "audit",
        rootValueKind: "operational-id",
      }),
    ).toBe("internal_record_123");
  });

  it("redacts credential-bearing URLs and serialized JSON strings", () => {
    const result = sanitizePersistenceValue({
      callback:
        "https://user:pass@example.test/callback?access_token=abc&safe=ok&signature=sig",
      serialized:
        '{"nested":{"Authorization":"Bearer secret","safe":"preserved"}}',
    });
    const text = JSON.stringify(result);
    expect(text).toContain("safe=ok");
    expect(text).toContain("preserved");
    expect(text).not.toMatch(/user:pass|abc|sig\"|Bearer secret/);
  });
  it("distinguishes shared references from true cycles", () => {
    const shared = { apiKey: "secret", value: "kept" };
    const root: Record<string, unknown> = { left: shared, right: shared };
    const mutualA: Record<string, unknown> = {};
    const mutualB: Record<string, unknown> = { other: mutualA };
    mutualA.other = mutualB;
    root.self = root;
    root.mutual = mutualA;
    expect(sanitizePersistenceValue(root)).toEqual({
      left: { apiKey: "[REDACTED]", value: "[REDACTED_SENSITIVE_TEXT]" },
      right: { apiKey: "[REDACTED]", value: "[REDACTED_SENSITIVE_TEXT]" },
      self: "[CIRCULAR]",
      mutual: { other: { other: "[CIRCULAR]" } },
    });
  });
  it("creates bounded failure records without raw text", () => {
    const safe = serializePersistenceSafeFailure(
      new ProviderError(
        "PROVIDER_UNAVAILABLE",
        "Bearer provider-secret private customer statement",
        "SAFE_WITH_BACKOFF",
        { body: "private response" },
      ),
    );
    expect(safe).toMatchObject({
      machineCode: "PROVIDER_PROVIDER_UNAVAILABLE",
      retryable: true,
      errorClass: "ProviderError",
    });
    expect(JSON.stringify(safe)).not.toMatch(
      /provider-secret|customer statement|private response/,
    );
    expect(safe.diagnosticFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("unified errors", () => {
  it("serializes machine-readable error data", () => {
    expect(new ValidationError("Bad input").toJSON()).toMatchObject({
      machineCode: "VALIDATION_ERROR",
      recoverability: "NON_RETRYABLE",
    });
  });
  it("marks retryable failures explicitly", () => {
    expect(new RetryableError("TEMPORARY", "Try later").recoverability).toBe(
      "RETRYABLE",
    );
  });
  it("retains standard Error behavior", () =>
    expect(new ConfigurationError()).toBeInstanceOf(Error));
  it("supports safe generic errors", () => {
    const error = new FicosError({
      machineCode: "TEST",
      humanDescription: "Test",
    });
    expect(error.name).toBe("FicosError");
  });
});
