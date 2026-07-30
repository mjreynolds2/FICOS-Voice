import { createHash, createHmac, randomUUID } from "node:crypto";
import {
  Prisma,
  ProviderKind,
  type PrismaClient,
  type TrustedWebhookVerifierRegistration,
} from "@/generated/prisma/client";
import { z } from "zod";
import {
  ConfigurationError,
  FatalStartupError,
  UntrustedWebhookVerifierError,
  ValidationError,
  WebhookVerifierVersionMismatchError,
} from "@/lib/commands/errors";
import {
  getRuntimeConfig,
  type RuntimeConfig,
} from "@/lib/config/runtime-config";
import { sanitizePersistenceValue } from "@/lib/privacy/persistence-sanitizer";
import { retrySqliteContention } from "@/lib/persistence/sqlite-contention";
import { constantTimeEqual } from "@/lib/security/constant-time";
import { secureId } from "@/lib/security/ids";
import { loadProductionWebhookSecretFile } from "@/lib/security/production-secret-file";
import {
  assertPayloadSize,
  validateRequest,
} from "@/lib/security/request-validation";

export type WebhookSignatureInput = Readonly<{
  payload: string;
  signature: string;
  timestamp: number;
}>;

export type PendingWebhookVerification<T = unknown> = Readonly<{
  verifierId: string;
  verifierConfigVersion: string;
  configurationFingerprint: string;
  provider: ProviderKind;
  providerEventId: string;
  signatureVersion: string;
  signedTimestamp: string;
  exactSignedPayloadHash: string;
  processingPayloadHash: string;
  replayIdentity: string;
  signatureHash: string;
  replayExpiresAt: string;
  verifiedAt: string;
  processingPayload: T;
}>;

export type WebhookVerifierDefinition<T = unknown> = Readonly<{
  verifierId: string;
  configVersion: string;
  provider: ProviderKind;
  secret: string | Uint8Array;
  schema: z.ZodType<T>;
  eventId:
    | {
        mode: "required";
        extract: (exactParsedPayload: unknown) => unknown;
      }
    | { mode: "derived" };
  signatureVersion?: string;
  toleranceSeconds?: number;
  maximumPayloadBytes?: number;
}>;

export interface TrustedWebhookVerifierRegistry {
  verify<T = unknown>(
    verifierId: string,
    input: WebhookSignatureInput,
    now?: Date,
  ): PendingWebhookVerification<T>;
  accepts(candidate: unknown): candidate is PendingWebhookVerification;
  assertActive(candidate: PendingWebhookVerification): void;
}

const trustedRegistries = new WeakSet<object>();
const trustedCandidates = new WeakMap<
  object,
  { registryId: string; verifierId: string; configVersion: string }
>();

export function assertTrustedWebhookVerifierRegistry(
  registry: TrustedWebhookVerifierRegistry,
): void {
  if (!trustedRegistries.has(registry as object)) {
    throw new UntrustedWebhookVerifierError();
  }
}

type ClosedVerifier = Readonly<{
  configVersion: string;
  provider: ProviderKind;
  verify(input: WebhookSignatureInput, now: Date): PendingWebhookVerification;
}>;

function createApprovedVerifierRegistry(
  definitions: readonly WebhookVerifierDefinition[],
  configurationFingerprint: string,
): TrustedWebhookVerifierRegistry {
  if (definitions.length === 0) {
    throw new ConfigurationError(
      "At least one approved webhook verifier must be registered.",
    );
  }
  const closedLookup = Object.create(null) as Record<string, ClosedVerifier>;
  const tuples = new Set<string>();
  for (const source of [...definitions]) {
    validateVerifierDefinition(source);
    const tuple = `${source.provider}\0${source.verifierId}\0${source.configVersion}`;
    if (tuples.has(tuple) || closedLookup[source.verifierId]) {
      throw new ConfigurationError(
        `Duplicate webhook verifier registration: ${source.verifierId}.`,
      );
    }
    tuples.add(tuple);
    const verifierId = String(source.verifierId);
    const configVersion = String(source.configVersion);
    const provider = source.provider;
    const secret = Buffer.from(
      typeof source.secret === "string"
        ? Buffer.from(source.secret, "utf8")
        : source.secret,
    );
    const schema = source.schema;
    const eventMode = source.eventId.mode;
    const extractEvent =
      source.eventId.mode === "required" ? source.eventId.extract : undefined;
    const signatureVersion = source.signatureVersion;
    const toleranceSeconds = source.toleranceSeconds;
    const maximumPayloadBytes = source.maximumPayloadBytes;
    const internalDefinition: WebhookVerifierDefinition = Object.freeze({
      verifierId,
      configVersion,
      provider,
      secret,
      schema,
      eventId:
        eventMode === "required"
          ? Object.freeze({ mode: "required" as const, extract: extractEvent! })
          : Object.freeze({ mode: "derived" as const }),
      signatureVersion,
      toleranceSeconds,
      maximumPayloadBytes,
    });
    closedLookup[verifierId] = Object.freeze({
      configVersion,
      provider,
      verify: (input: WebhookSignatureInput, now: Date) =>
        verifyWebhookDefinition(
          internalDefinition,
          input,
          now,
          configurationFingerprint,
        ),
    });
  }
  Object.freeze(closedLookup);

  const registryId = `registry_${randomUUID()}`;
  const registryReference: { current?: TrustedWebhookVerifierRegistry } = {};
  const verify = <T = unknown>(
    verifierId: string,
    input: WebhookSignatureInput,
    now = new Date(),
  ): PendingWebhookVerification<T> => {
    if (
      !registryReference.current ||
      !trustedRegistries.has(registryReference.current as object)
    ) {
      throw new ConfigurationError("Webhook verifier registry is not trusted.");
    }
    const verifier = closedLookup[verifierId];
    if (!verifier) {
      throw new ValidationError("The webhook verifier is not registered.", {
        verifierId,
      });
    }
    const candidate = verifier.verify(
      Object.freeze({ ...input }),
      new Date(now.getTime()),
    ) as PendingWebhookVerification<T>;
    trustedCandidates.set(candidate as object, {
      registryId,
      verifierId: candidate.verifierId,
      configVersion: candidate.verifierConfigVersion,
    });
    return candidate;
  };
  const accepts = (
    candidate: unknown,
  ): candidate is PendingWebhookVerification =>
    Boolean(
      candidate &&
      typeof candidate === "object" &&
      trustedCandidates.get(candidate)?.registryId === registryId,
    );
  const assertActive = (candidate: PendingWebhookVerification): void => {
    const provenance = trustedCandidates.get(candidate as object);
    const verifier = closedLookup[candidate.verifierId];
    if (
      verifier &&
      verifier.configVersion !== candidate.verifierConfigVersion
    ) {
      throw new WebhookVerifierVersionMismatchError(
        candidate.verifierId,
        candidate.verifierConfigVersion,
        verifier.configVersion,
      );
    }
    if (
      !provenance ||
      !verifier ||
      provenance.registryId !== registryId ||
      candidate.configurationFingerprint !== configurationFingerprint
    ) {
      throw new UntrustedWebhookVerifierError(candidate.verifierId);
    }
  };
  const registry = Object.freeze(
    Object.create(null, {
      verify: { value: verify },
      accepts: { value: accepts },
      assertActive: { value: assertActive },
    }) as TrustedWebhookVerifierRegistry,
  );
  registryReference.current = registry;
  Object.freeze(registryReference);
  trustedRegistries.add(registry as object);
  return registry;
}

function validateVerifierDefinition(
  definition: WebhookVerifierDefinition,
): void {
  if (!/^[a-z0-9][a-z0-9._-]{2,99}$/i.test(definition.verifierId)) {
    throw new ConfigurationError("Webhook verifier ID is invalid.");
  }
  if (!/^[A-Za-z0-9._-]{1,50}$/.test(definition.configVersion)) {
    throw new ConfigurationError(
      "Webhook verifier configuration version is invalid.",
    );
  }
  if (Buffer.from(definition.secret).byteLength < 32) {
    throw new ConfigurationError(
      "Webhook verifier signing secret must contain at least 32 characters.",
    );
  }
}

function normalizeProviderEventId(value: unknown): string {
  if (
    typeof value === "number" &&
    (!Number.isSafeInteger(value) || !Number.isFinite(value))
  ) {
    throw new ValidationError(
      "The signed provider event identifier is not a safe integer.",
    );
  }
  if (typeof value !== "string" && typeof value !== "number") {
    throw new ValidationError(
      "The signed provider event identifier is missing or malformed.",
    );
  }
  const normalized = String(value).trim();
  if (!normalized || normalized.length > 200) {
    throw new ValidationError(
      "The signed provider event identifier is missing or malformed.",
    );
  }
  return normalized;
}

type JsonPrimitive = string | number | boolean | null;
export type ImmutableJson =
  | JsonPrimitive
  | readonly ImmutableJson[]
  | { readonly [key: string]: ImmutableJson };

function normalizeJsonCompatible(
  value: unknown,
  ancestors: Set<object> = new Set(),
): ImmutableJson {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new ValidationError(
        "Verified processing payload contains a non-finite number.",
      );
    }
    return value;
  }
  if (
    value === undefined ||
    typeof value === "bigint" ||
    typeof value === "symbol" ||
    typeof value === "function"
  ) {
    throw new ValidationError(
      "Verified processing payload is not JSON-compatible.",
    );
  }
  if (typeof value !== "object") {
    throw new ValidationError(
      "Verified processing payload is not JSON-compatible.",
    );
  }
  if (
    value instanceof Date ||
    value instanceof Map ||
    value instanceof Set ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer
  ) {
    throw new ValidationError(
      "Verified processing payload contains an unsupported mutable value.",
    );
  }
  const prototype = Object.getPrototypeOf(value);
  if (
    !Array.isArray(value) &&
    prototype !== Object.prototype &&
    prototype !== null
  ) {
    throw new ValidationError(
      "Verified processing payload contains an unsupported class instance.",
    );
  }
  if (ancestors.has(value)) {
    throw new ValidationError("Verified processing payload contains a cycle.");
  }
  const nextAncestors = new Set(ancestors);
  nextAncestors.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJsonCompatible(item, nextAncestors));
  }
  const detached = Object.create(null) as Record<string, ImmutableJson>;
  for (const [key, child] of Object.entries(value)) {
    detached[key] = normalizeJsonCompatible(child, nextAncestors);
  }
  return detached;
}

function deepFreezeJson<T extends ImmutableJson>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) {
      deepFreezeJson(child);
    }
    Object.freeze(value);
  }
  return value;
}

export function detachAndFreezeProcessingPayload(
  value: unknown,
): ImmutableJson {
  return deepFreezeJson(normalizeJsonCompatible(value));
}

export function verifyWebhookDefinition(
  definition: WebhookVerifierDefinition,
  input: WebhookSignatureInput,
  now: Date,
  configurationFingerprint: string,
): PendingWebhookVerification {
  assertPayloadSize(input.payload, definition.maximumPayloadBytes ?? 1_000_000);
  if (!Number.isSafeInteger(input.timestamp)) {
    throw new ValidationError("Webhook timestamp must be an integer.");
  }
  const toleranceMs = (definition.toleranceSeconds ?? 300) * 1000;
  const signedTimestampMs = input.timestamp * 1000;
  if (Math.abs(now.getTime() - signedTimestampMs) > toleranceMs) {
    throw new ValidationError(
      "Webhook timestamp is outside the accepted tolerance.",
    );
  }
  const expected = signWebhookPayload(
    definition.secret,
    input.timestamp,
    input.payload,
  );
  if (!constantTimeEqual(expected, input.signature)) {
    throw new ValidationError("Webhook signature is invalid.");
  }

  const exactSignedPayloadHash = exactPayloadHash(input.payload);
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.payload);
  } catch {
    throw new ValidationError("Webhook payload is not valid JSON.");
  }
  const validated = validateRequest(definition.schema, parsed);
  const detachedValidated = normalizeJsonCompatible(validated);
  const processingPayload = detachAndFreezeProcessingPayload(
    sanitizePersistenceValue(detachedValidated, { context: "provider" }),
  );
  const processingPayloadHash = canonicalPayloadHash(processingPayload);
  const signatureVersion = definition.signatureVersion ?? "v1";
  const providerEventId =
    definition.eventId.mode === "required"
      ? normalizeProviderEventId(definition.eventId.extract(parsed))
      : `derived_${createHash("sha256")
          .update(
            [
              definition.provider,
              String(input.timestamp),
              exactSignedPayloadHash,
            ].join(":"),
          )
          .digest("hex")}`;
  const replayIdentity = deriveWebhookReplayIdentity({
    provider: definition.provider,
    verifierId: definition.verifierId,
    verifierConfigVersion: definition.configVersion,
    configurationFingerprint,
    signatureVersion,
    timestamp: input.timestamp,
    exactSignedPayloadHash,
  });
  const candidate = Object.freeze({
    verifierId: definition.verifierId,
    verifierConfigVersion: definition.configVersion,
    configurationFingerprint,
    provider: definition.provider,
    providerEventId,
    signatureVersion,
    signedTimestamp: new Date(signedTimestampMs).toISOString(),
    exactSignedPayloadHash,
    processingPayloadHash,
    replayIdentity,
    signatureHash: createHash("sha256").update(input.signature).digest("hex"),
    replayExpiresAt: new Date(signedTimestampMs + toleranceMs).toISOString(),
    verifiedAt: now.toISOString(),
    processingPayload,
  });
  return candidate;
}

function createProductionWebhookVerifierComponents(
  config: RuntimeConfig,
  signingSecretBytes: Uint8Array,
): Readonly<{
  registry: TrustedWebhookVerifierRegistry;
  configurationFingerprint: string;
  provisionRegistration(db: PrismaClient): Promise<void>;
  registrationMatches(
    registration: TrustedWebhookVerifierRegistration | null,
  ): boolean;
}> {
  if (config.APP_ENV !== "production") {
    throw new ConfigurationError(
      "The production webhook registry requires APP_ENV=production.",
    );
  }
  const configurationFingerprint = deriveVerifierConfigurationFingerprint({
    verifierId: config.WEBHOOK_VERIFIER_ID,
    configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
    provider: ProviderKind.CRM,
    toleranceSeconds: config.WEBHOOK_TOLERANCE_SECONDS,
    maximumPayloadBytes: config.MAX_WEBHOOK_PAYLOAD_BYTES,
    secret: signingSecretBytes,
  });
  const registry = createApprovedVerifierRegistry(
    [
      {
        verifierId: config.WEBHOOK_VERIFIER_ID,
        configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
        provider: ProviderKind.CRM,
        secret: signingSecretBytes,
        schema: z.record(z.string(), z.unknown()),
        eventId: {
          mode: "required",
          extract: (payload) =>
            payload && typeof payload === "object" && "eventId" in payload
              ? payload.eventId
              : undefined,
        },
        toleranceSeconds: config.WEBHOOK_TOLERANCE_SECONDS,
        maximumPayloadBytes: config.MAX_WEBHOOK_PAYLOAD_BYTES,
      },
    ],
    configurationFingerprint,
  );
  const registrationMatches = (
    registration: TrustedWebhookVerifierRegistration | null,
  ): boolean =>
    Boolean(
      registration?.enabled &&
      registration.productionApproved &&
      registration.providerKind === ProviderKind.CRM &&
      registration.verifierId === config.WEBHOOK_VERIFIER_ID &&
      registration.configVersion === config.WEBHOOK_VERIFIER_CONFIG_VERSION &&
      registration.configurationFingerprint === configurationFingerprint,
    );
  const provisionRegistration = async (db: PrismaClient): Promise<void> => {
    await retrySqliteContention(
      "bootstrap.verifier-provisioning",
      async () => {
        const selector = {
          verifierId_configVersion: {
            verifierId: config.WEBHOOK_VERIFIER_ID,
            configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
          },
        } as const;
        let registration =
          await db.trustedWebhookVerifierRegistration.findUnique({
            where: selector,
          });
        if (!registration) {
          try {
            registration = await db.trustedWebhookVerifierRegistration.create({
              data: {
                id: secureId("verifier_registration"),
                verifierId: config.WEBHOOK_VERIFIER_ID,
                configVersion: config.WEBHOOK_VERIFIER_CONFIG_VERSION,
                providerKind: ProviderKind.CRM,
                enabled: true,
                productionApproved: true,
                configurationFingerprint,
              },
            });
          } catch (error) {
            if (!(
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === "P2002"
            )) {
              throw error;
            }
            registration =
              await db.trustedWebhookVerifierRegistration.findUnique({
                where: selector,
              });
          }
        }
        if (registrationMatches(registration)) return;
        if (
          !registration?.enabled ||
          !registration.productionApproved ||
          registration.providerKind !== ProviderKind.CRM
        ) {
          throw new FatalStartupError(
            "The configured webhook verifier registration is not approved.",
          );
        }
        if (registration.configurationFingerprint !== null) {
          throw new FatalStartupError(
            "The webhook verifier fingerprint differs from the reviewed database registration.",
          );
        }
        const provisioned =
          await db.trustedWebhookVerifierRegistration.updateMany({
            where: {
              id: registration.id,
              configurationFingerprint: null,
            },
            data: { configurationFingerprint },
          });
        if (provisioned.count === 1) return;
        registration = await db.trustedWebhookVerifierRegistration.findUnique({
          where: selector,
        });
        if (!registrationMatches(registration)) {
          throw new FatalStartupError(
            "The webhook verifier fingerprint differs from the reviewed database registration.",
          );
        }
      },
      { attempts: 8, baseDelayMs: 4 },
    );
  };
  return Object.freeze({
    registry,
    configurationFingerprint,
    provisionRegistration,
    registrationMatches,
  });
}

export type ProductionComposition = Readonly<{
  runtimeConfig: RuntimeConfig;
  webhookVerifierRegistry: TrustedWebhookVerifierRegistry;
  provisionWebhookVerifierRegistration(db: PrismaClient): Promise<void>;
  webhookVerifierRegistrationMatches(
    registration: TrustedWebhookVerifierRegistration | null,
  ): boolean;
}>;

let productionComposition: ProductionComposition | undefined;
let productionWebhook:
  ReturnType<typeof createProductionWebhookVerifierComponents> | undefined;
let productionSecretFilePath: string | undefined;

/**
 * Sole production composition root. It accepts no caller-provided values,
 * snapshots the validated process environment once, and invokes the
 * production registry issuer while that issuer remains module-private.
 */
export function loadProductionCompositionFromEnvironment(): ProductionComposition {
  const runtimeConfig = getRuntimeConfig();
  if (
    runtimeConfig.APP_ENV !== "production" ||
    runtimeConfig.NODE_ENV !== "production"
  ) {
    throw new ConfigurationError(
      "Production composition requires the real matching production environment.",
    );
  }
  if (productionWebhook) {
    if (
      process.env.WEBHOOK_SIGNING_SECRET ||
      process.env.WEBHOOK_SIGNING_SECRET_FILE !== productionSecretFilePath
    ) {
      throw new ConfigurationError(
        "Production webhook secret-file configuration changed after composition.",
      );
    }
  } else {
    productionSecretFilePath = runtimeConfig.WEBHOOK_SIGNING_SECRET_FILE!;
    const secretBytes = loadProductionWebhookSecretFile(
      productionSecretFilePath,
    );
    try {
      productionWebhook = createProductionWebhookVerifierComponents(
        runtimeConfig,
        secretBytes,
      );
    } finally {
      secretBytes.fill(0);
    }
  }
  const webhook = productionWebhook;
  productionComposition = Object.freeze({
    runtimeConfig,
    webhookVerifierRegistry: webhook.registry,
    provisionWebhookVerifierRegistration: webhook.provisionRegistration,
    webhookVerifierRegistrationMatches: webhook.registrationMatches,
  });
  return productionComposition;
}

export function deriveVerifierConfigurationFingerprint(input: {
  verifierId: string;
  configVersion: string;
  provider: ProviderKind;
  toleranceSeconds: number;
  maximumPayloadBytes: number;
  secret: Uint8Array;
}): string {
  const secretDigest = createHash("sha256").update(input.secret).digest("hex");
  return createHash("sha256")
    .update(
      [
        "process.env",
        input.provider,
        input.verifierId,
        input.configVersion,
        String(input.toleranceSeconds),
        String(input.maximumPayloadBytes),
        secretDigest,
      ].join(":"),
    )
    .digest("hex");
}

export function canonicalizeJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new ValidationError(
        "Webhook payload contains a non-finite number.",
      );
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalizeJson).join(",")}]`;
  }
  if (typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(
        ([key, child]) => `${JSON.stringify(key)}:${canonicalizeJson(child)}`,
      )
      .join(",")}}`;
  }
  throw new ValidationError("Webhook payload contains an unsupported value.");
}

/**
 * Canonicalization binds the sanitized, parsed processing representation.
 * Cryptographic signature and replay identity always bind exact provider bytes.
 */
export function canonicalPayloadHash(payload: unknown): string {
  return createHash("sha256").update(canonicalizeJson(payload)).digest("hex");
}

export function exactPayloadHash(payload: string): string {
  return createHash("sha256")
    .update(Buffer.from(payload, "utf8"))
    .digest("hex");
}

export function deriveWebhookReplayIdentity(input: {
  provider: string;
  verifierId: string;
  verifierConfigVersion: string;
  configurationFingerprint?: string;
  signatureVersion: string;
  timestamp: number;
  exactSignedPayloadHash: string;
}): string {
  return createHash("sha256")
    .update(
      [
        input.provider.trim().toLowerCase(),
        input.verifierId,
        input.verifierConfigVersion,
        input.configurationFingerprint ?? "",
        input.signatureVersion,
        String(input.timestamp),
        input.exactSignedPayloadHash,
      ].join(":"),
    )
    .digest("hex");
}

export function signWebhookPayload(
  secret: string | Uint8Array,
  timestamp: number,
  payload: string,
): string {
  return createHmac(
    "sha256",
    typeof secret === "string" ? Buffer.from(secret, "utf8") : secret,
  )
    .update(`${timestamp}.`)
    .update(Buffer.from(payload, "utf8"))
    .digest("hex");
}
