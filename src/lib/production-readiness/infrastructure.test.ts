import { MetricKind, ProviderKind } from "@/generated/prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  ConfigurationError,
  UntrustedWebhookVerifierError,
  ValidationError,
} from "@/lib/commands/errors";
import { HealthService } from "@/lib/health/health-service";
import { calculateBackoff } from "@/lib/jobs/backoff";
import { InMemoryMetrics, METRIC_KEYS } from "@/lib/observability/metrics";
import { LocalRateLimiter } from "@/lib/rate-limit/local-rate-limiter";
import { GracefulShutdown, verifySafeStartup } from "@/lib/recovery/lifecycle";
import {
  canonicalPayloadHash,
  assertTrustedWebhookVerifierRegistry,
  detachAndFreezeProcessingPayload,
  deriveWebhookReplayIdentity,
  exactPayloadHash,
  signWebhookPayload,
} from "@/lib/webhooks/webhook-framework";
import { createIsolatedTestVerifierRegistry } from "@/lib/webhooks/testing";
import { z } from "zod";

describe("durable retry policy", () => {
  it("starts with the base delay", () =>
    expect(calculateBackoff(1, { baseDelayMs: 1000 })).toBe(1000));
  it("uses deterministic exponential backoff", () =>
    expect(calculateBackoff(4, { baseDelayMs: 1000 })).toBe(8000));
  it("caps long retry delays", () =>
    expect(
      calculateBackoff(10, { baseDelayMs: 1000, maximumDelayMs: 5000 }),
    ).toBe(5000));
  it("rejects invalid attempt numbers", () =>
    expect(() => calculateBackoff(0, { baseDelayMs: 1000 })).toThrow(
      RangeError,
    ));
});

describe("provider-neutral webhook framework", () => {
  const timestamp = 1_800_000_000;
  const now = new Date(timestamp * 1000);
  const payload = JSON.stringify({ eventId: "evt-1", value: 4 });
  const secret = "webhook-test-secret-with-enough-entropy-0001";
  const schema = z.object({ eventId: z.string(), value: z.number() });

  function registry(
    overrides: Partial<{
      verifierId: string;
      configVersion: string;
      secret: string;
      schema: z.ZodType;
      eventId: {
        mode: "required";
        extract: (payload: unknown) => unknown;
      };
      maximumPayloadBytes: number;
    }> = {},
  ) {
    return createIsolatedTestVerifierRegistry([
      {
        verifierId: overrides.verifierId ?? "test.telephony.hmac",
        configVersion: overrides.configVersion ?? "1",
        provider: ProviderKind.TELEPHONY,
        secret: overrides.secret ?? secret,
        schema: overrides.schema ?? schema,
        eventId: overrides.eventId ?? {
          mode: "required",
          extract: (value) =>
            value && typeof value === "object" && "eventId" in value
              ? value.eventId
              : undefined,
        },
        maximumPayloadBytes: overrides.maximumPayloadBytes,
      },
    ]);
  }

  it("validates a correctly signed payload", async () => {
    expect(
      registry().verify(
        "test.telephony.hmac",
        {
          payload,
          timestamp,
          signature: signWebhookPayload(secret, timestamp, payload),
        },
        now,
      ),
    ).toMatchObject({
      processingPayload: {
        eventId: "evt-1",
        value: "[REDACTED_NUMERIC_VALUE]",
      },
      provider: ProviderKind.TELEPHONY,
      providerEventId: "evt-1",
      verifierId: "test.telephony.hmac",
      verifierConfigVersion: "1",
    });
  });
  it("rejects an invalid signature", async () => {
    expect(() =>
      registry().verify(
        "test.telephony.hmac",
        {
          payload,
          timestamp,
          signature: "bad",
        },
        now,
      ),
    ).toThrow(ValidationError);
  });
  it("rejects an expired timestamp", async () => {
    expect(() =>
      registry().verify(
        "test.telephony.hmac",
        {
          payload,
          timestamp: timestamp - 1000,
          signature: signWebhookPayload(secret, timestamp - 1000, payload),
        },
        now,
      ),
    ).toThrow("timestamp");
  });
  it("canonicalizes object keys deterministically", () => {
    expect(canonicalPayloadHash({ b: 2, a: { d: 4, c: 3 } })).toBe(
      canonicalPayloadHash({ a: { c: 3, d: 4 }, b: 2 }),
    );
  });
  it("uses fixed Unicode code-unit ordering for processing canonicalization", () => {
    const composed = "\u00e9";
    const decomposed = "e\u0301";
    expect(canonicalPayloadHash({ [composed]: 1, [decomposed]: 2 })).not.toBe(
      canonicalPayloadHash({ [composed]: 2, [decomposed]: 1 }),
    );
    expect(canonicalPayloadHash({ z: 1, [composed]: 2, [decomposed]: 3 })).toBe(
      canonicalPayloadHash({ [decomposed]: 3, z: 1, [composed]: 2 }),
    );
  });
  it("binds replay identity to exact bytes and verifier version", () => {
    const first = deriveWebhookReplayIdentity({
      provider: ProviderKind.CRM,
      verifierId: "crm",
      verifierConfigVersion: "1",
      signatureVersion: "v1",
      timestamp,
      exactSignedPayloadHash: exactPayloadHash('{"eventId":"one"}'),
    });
    expect(
      deriveWebhookReplayIdentity({
        provider: ProviderKind.CRM,
        verifierId: "crm",
        verifierConfigVersion: "2",
        signatureVersion: "v1",
        timestamp,
        exactSignedPayloadHash: exactPayloadHash('{"eventId":"one"}'),
      }),
    ).not.toBe(first);
  });
  it("rejects malformed JSON after signature validation", async () => {
    const malformed = "{";
    expect(() =>
      registry().verify(
        "test.telephony.hmac",
        {
          payload: malformed,
          timestamp,
          signature: signWebhookPayload(secret, timestamp, malformed),
        },
        now,
      ),
    ).toThrow("JSON");
  });
  it("rejects schema-invalid payloads", async () => {
    const wrong = JSON.stringify({ eventId: 2 });
    expect(() =>
      registry().verify(
        "test.telephony.hmac",
        {
          payload: wrong,
          timestamp,
          signature: signWebhookPayload(secret, timestamp, wrong),
        },
        now,
      ),
    ).toThrow("schema");
  });
  it("enforces webhook payload size", async () => {
    const verifier = registry({
      maximumPayloadBytes: 2,
    });
    expect(() =>
      verifier.verify(
        "test.telephony.hmac",
        {
          payload,
          timestamp,
          signature: signWebhookPayload(secret, timestamp, payload),
        },
        now,
      ),
    ).toThrow("size");
  });
  it("separates exact signed bytes from transformed processing data", () => {
    const transformed = registry({
      schema: z
        .object({
          eventId: z.string(),
          count: z.coerce.number().default(3),
          ignored: z.string().optional(),
        })
        .transform(({ eventId, count }) => ({ eventId, total: count * 2 })),
    });
    const raw = '{"eventId":"evt-transform","count":"4","unknown":"strip"}';
    const result = transformed.verify(
      "test.telephony.hmac",
      {
        payload: raw,
        timestamp,
        signature: signWebhookPayload(secret, timestamp, raw),
      },
      now,
    );
    expect(result.processingPayload).toEqual({
      eventId: "evt-transform",
      total: "[REDACTED_NUMERIC_VALUE]",
    });
    expect(result.exactSignedPayloadHash).toBe(exactPayloadHash(raw));
    expect(result.processingPayloadHash).toBe(
      canonicalPayloadHash(result.processingPayload),
    );
  });
  it("extracts authenticated event identity before schema stripping or transformation", () => {
    const transformed = registry({
      schema: z
        .object({ eventId: z.string(), value: z.coerce.number() })
        .transform(({ value }) => ({ normalizedValue: value + 1 })),
    });
    const raw = '{"eventId":"evt-before-transform","value":"4"}';
    const result = transformed.verify(
      "test.telephony.hmac",
      {
        payload: raw,
        timestamp,
        signature: signWebhookPayload(secret, timestamp, raw),
      },
      now,
    );
    expect(result.providerEventId).toBe("evt-before-transform");
    expect(result.processingPayload).toEqual({
      normalizedValue: "[REDACTED_NUMERIC_VALUE]",
    });
  });
  it("distinguishes duplicate keys, unsafe integers, whitespace, and key order at the byte layer", () => {
    const variants = [
      '{"eventId":"evt","value":1,"value":2}',
      '{"eventId":"evt","value":2}',
      '{"eventId":"evt","unsafe":9007199254740993}',
      '{"eventId":"evt","unsafe":9007199254740992}',
      '{ "eventId": "evt", "value": 2 }',
      '{"value":2,"eventId":"evt"}',
    ];
    expect(new Set(variants.map(exactPayloadHash)).size).toBe(variants.length);
  });
  it("supports provider-specific nested and numeric event identifiers", () => {
    const nested = registry({
      schema: z.record(z.string(), z.unknown()),
      eventId: {
        mode: "required",
        extract: (value) =>
          value &&
          typeof value === "object" &&
          "meta" in value &&
          value.meta &&
          typeof value.meta === "object" &&
          "deliveryId" in value.meta
            ? value.meta.deliveryId
            : undefined,
      },
    });
    const raw = '{"meta":{"deliveryId":42},"eventId":"caller-decoy"}';
    expect(
      nested.verify(
        "test.telephony.hmac",
        {
          payload: raw,
          timestamp,
          signature: signWebhookPayload(secret, timestamp, raw),
        },
        now,
      ).providerEventId,
    ).toBe("42");
  });
  it("derives a stable authenticated identity when a provider has no event ID", () => {
    const derived = createIsolatedTestVerifierRegistry([
      {
        verifierId: "test.telephony.derived",
        configVersion: "1",
        provider: ProviderKind.TELEPHONY,
        secret,
        schema,
        eventId: { mode: "derived" },
      },
    ]);
    const first = derived.verify(
      "test.telephony.derived",
      {
        payload,
        timestamp,
        signature: signWebhookPayload(secret, timestamp, payload),
      },
      now,
    );
    const second = derived.verify(
      "test.telephony.derived",
      {
        payload,
        timestamp,
        signature: signWebhookPayload(secret, timestamp, payload),
      },
      now,
    );
    expect(first.providerEventId).toMatch(/^derived_[a-f0-9]{64}$/);
    expect(second.providerEventId).toBe(first.providerEventId);
  });
  it("rejects duplicate verifier registrations", () => {
    const definition = {
      verifierId: "test.telephony.duplicate",
      configVersion: "1",
      provider: ProviderKind.TELEPHONY,
      secret,
      schema,
      eventId: { mode: "derived" as const },
    };
    expect(() =>
      createIsolatedTestVerifierRegistry([definition, definition]),
    ).toThrow(ConfigurationError);
  });
  it("keeps approved verifier lookup closed against runtime mutation", () => {
    const definition = {
      verifierId: "test.telephony.immutable",
      configVersion: "1",
      provider: ProviderKind.TELEPHONY,
      secret,
      schema,
      eventId: { mode: "derived" as const },
    };
    const definitions = [definition];
    const approved = createIsolatedTestVerifierRegistry(definitions);
    definitions.splice(0, 1);
    definition.secret = "attacker-secret-with-enough-length-0000001";
    expect(() => {
      (approved as unknown as Record<string, unknown>).verifierMap = {
        attacker: true,
      };
    }).toThrow();
    expect(Object.prototype.hasOwnProperty.call(approved, "verifierMap")).toBe(
      false,
    );
    const result = approved.verify(
      "test.telephony.immutable",
      {
        payload,
        timestamp,
        signature: signWebhookPayload(secret, timestamp, payload),
      },
      now,
    );
    expect(result.verifierId).toBe("test.telephony.immutable");
    expect(() =>
      approved.verify(
        "test.telephony.immutable",
        {
          payload,
          timestamp,
          signature: signWebhookPayload(definition.secret, timestamp, payload),
        },
        now,
      ),
    ).toThrow(ValidationError);
  });
  it("deeply detaches and freezes verified processing payloads", () => {
    const shared = { answer: "known" };
    const source = {
      nested: { items: [shared] },
      secondReference: shared,
    };
    const detached = detachAndFreezeProcessingPayload(source) as {
      readonly nested: {
        readonly items: readonly [{ readonly answer: string }];
      };
      readonly secondReference: { readonly answer: string };
    };
    source.nested.items[0].answer = "changed";
    source.nested.items.push({ answer: "new" });
    expect(detached.nested.items).toEqual([{ answer: "known" }]);
    expect(detached.secondReference).toEqual({ answer: "known" });
    expect(detached.nested.items[0]).not.toBe(detached.secondReference);
    expect(Object.isFrozen(detached)).toBe(true);
    expect(Object.isFrozen(detached.nested)).toBe(true);
    expect(Object.isFrozen(detached.nested.items)).toBe(true);
    expect(() => {
      (detached.nested.items as unknown as Array<{ answer: string }>).push({
        answer: "tampered",
      });
    }).toThrow();
  });
  it.each([
    new Date(),
    new Map([["key", "value"]]),
    new Set(["value"]),
    new Uint8Array([1, 2]),
    new (class MutableValue {
      value = "unsafe";
    })(),
  ])("rejects unsupported mutable processing values", (value) => {
    expect(() => detachAndFreezeProcessingPayload({ value })).toThrow(
      ValidationError,
    );
  });
  it("rejects missing and unsafe numeric signed event identifiers", () => {
    for (const raw of [
      '{"value":1}',
      '{"eventId":9007199254740993,"value":1}',
    ]) {
      expect(() =>
        registry({
          schema: z.record(z.string(), z.unknown()),
        }).verify(
          "test.telephony.hmac",
          {
            payload: raw,
            timestamp,
            signature: signWebhookPayload(secret, timestamp, raw),
          },
          now,
        ),
      ).toThrow(ValidationError);
    }
  });
  it("keeps test-only construction outside production provenance regardless of environment", () => {
    vi.stubEnv("APP_ENV", "production");
    const isolated = registry();
    expect(() => assertTrustedWebhookVerifierRegistry(isolated)).toThrow(
      UntrustedWebhookVerifierError,
    );
    vi.unstubAllEnvs();
  });
  it("handles verifier rotation and same-version foreign registries explicitly", () => {
    const oldRegistry = registry({ configVersion: "1" });
    const oldCandidate = oldRegistry.verify(
      "test.telephony.hmac",
      {
        payload,
        timestamp,
        signature: signWebhookPayload(secret, timestamp, payload),
      },
      now,
    );
    const rotated = registry({ configVersion: "2" });
    expect(() => rotated.assertActive(oldCandidate)).toThrow(
      UntrustedWebhookVerifierError,
    );
    const attacker = registry({
      configVersion: "1",
      secret: "attacker-controlled-secret-with-32-characters",
    });
    const attackerPayload = '{"eventId":"evt-attacker","value":4}';
    const attackerCandidate = attacker.verify(
      "test.telephony.hmac",
      {
        payload: attackerPayload,
        timestamp,
        signature: signWebhookPayload(
          "attacker-controlled-secret-with-32-characters",
          timestamp,
          attackerPayload,
        ),
      },
      now,
    );
    expect(() => oldRegistry.assertActive(attackerCandidate)).toThrow(
      UntrustedWebhookVerifierError,
    );
  });
});

describe("development rate limiting", () => {
  it("allows requests within a window", () => {
    const limiter = new LocalRateLimiter({
      limit: 2,
      windowMs: 1000,
      now: () => 0,
    });
    expect(limiter.check({ agencyId: "a" }).allowed).toBe(true);
  });
  it("rejects requests over the limit", () => {
    const limiter = new LocalRateLimiter({
      limit: 1,
      windowMs: 1000,
      now: () => 0,
    });
    limiter.check({ callerId: "c" });
    expect(limiter.check({ callerId: "c" })).toMatchObject({
      allowed: false,
      retryAfterMs: 1000,
    });
  });
  it("isolates agency, caller, endpoint, and provider keys", () => {
    const limiter = new LocalRateLimiter({
      limit: 1,
      windowMs: 1000,
      now: () => 0,
    });
    limiter.check({ agencyId: "a", endpoint: "/one" });
    expect(limiter.check({ agencyId: "a", endpoint: "/two" }).allowed).toBe(
      true,
    );
  });
  it("resets expired windows", () => {
    let time = 0;
    const limiter = new LocalRateLimiter({
      limit: 1,
      windowMs: 1000,
      now: () => time,
    });
    limiter.check({ provider: "CRM" });
    time = 1000;
    expect(limiter.check({ provider: "CRM" }).allowed).toBe(true);
  });
});

describe("health framework", () => {
  it("reports healthy required dependencies", async () => {
    const service = new HealthService([
      async () => ({ name: "database", status: "UP", required: true }),
    ]);
    expect(await service.snapshot()).toMatchObject({
      status: "HEALTHY",
      readiness: true,
    });
  });
  it("reports unavailable required dependencies", async () => {
    const service = new HealthService([
      async () => ({ name: "database", status: "DOWN", required: true }),
    ]);
    expect(await service.snapshot()).toMatchObject({
      status: "UNHEALTHY",
      readiness: false,
    });
  });
  it("reports optional degradation without failing readiness", async () => {
    const service = new HealthService([
      async () => ({ name: "simulator", status: "DEGRADED", required: false }),
    ]);
    expect(await service.snapshot()).toMatchObject({
      status: "DEGRADED",
      readiness: true,
    });
  });
  it("always identifies simulation and no external connection", async () => {
    expect((await new HealthService([]).snapshot()).simulation).toEqual({
      enabled: true,
      externalProvidersConnected: false,
    });
  });
});

describe("metrics and lifecycle recovery", () => {
  it("records provider-neutral metric points", () => {
    const metrics = new InMemoryMetrics();
    metrics.record({
      key: METRIC_KEYS.errors,
      kind: MetricKind.COUNTER,
      value: 1,
    });
    expect(metrics.sum(METRIC_KEYS.errors)).toBe(1);
  });
  it("returns defensive metric snapshots", () => {
    const metrics = new InMemoryMetrics();
    metrics.record({
      key: "x",
      kind: MetricKind.GAUGE,
      value: 2,
      labels: { queue: "callbacks" },
    });
    expect(metrics.snapshot()).toHaveLength(1);
  });
  it("stops accepting work during shutdown", async () => {
    const lifecycle = new GracefulShutdown();
    expect(await lifecycle.shutdown(10)).toEqual({
      graceful: true,
      pendingOperations: 0,
    });
    await expect(lifecycle.track(async () => true)).rejects.toThrow("Shutdown");
  });
  it("waits for tracked work to drain", async () => {
    const lifecycle = new GracefulShutdown();
    let finish!: () => void;
    const work = lifecycle.track(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const shutdown = lifecycle.shutdown(100);
    finish();
    await work;
    await expect(shutdown).resolves.toMatchObject({ graceful: true });
  });
  it("reports startup verification failures without leaking raw errors", async () => {
    const result = await verifySafeStartup([
      { name: "configuration", verify: async () => undefined },
      {
        name: "database",
        verify: async () => {
          throw new Error("unavailable");
        },
      },
    ]);
    expect(result).toMatchObject({
      ready: false,
      results: [
        { ok: true },
        { ok: false, error: "An operation failure was recorded." },
      ],
    });
  });
});
