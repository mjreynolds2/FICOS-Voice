import { createHash, randomUUID } from "node:crypto";
import {
  ConfigurationError,
  UntrustedWebhookVerifierError,
} from "@/lib/commands/errors";
import {
  signWebhookPayload,
  verifyWebhookDefinition,
  type PendingWebhookVerification,
  type TrustedWebhookVerifierRegistry,
  type WebhookSignatureInput,
  type WebhookVerifierDefinition,
} from "@/lib/webhooks/webhook-framework";

export { signWebhookPayload, type WebhookVerifierDefinition };

/**
 * Test-only verifier provenance. This module deliberately owns a brand that the
 * production verifier framework never imports, reads, or accepts.
 */
const isolatedTestCandidates = new WeakMap<object, string>();

export function createIsolatedTestVerifierRegistry(
  definitions: readonly WebhookVerifierDefinition[],
  options: { configurationFingerprint?: string } = {},
): TrustedWebhookVerifierRegistry {
  if (definitions.length === 0) {
    throw new ConfigurationError(
      "At least one isolated test verifier must be registered.",
    );
  }
  const copied = Object.create(null) as Record<
    string,
    Readonly<WebhookVerifierDefinition>
  >;
  const tuples = new Set<string>();
  for (const source of [...definitions]) {
    const tuple = `${source.provider}\0${source.verifierId}\0${source.configVersion}`;
    if (tuples.has(tuple) || copied[source.verifierId]) {
      throw new ConfigurationError(
        `Duplicate webhook verifier registration: ${source.verifierId}.`,
      );
    }
    tuples.add(tuple);
    copied[source.verifierId] = Object.freeze({
      ...source,
      eventId: Object.freeze({ ...source.eventId }),
    });
  }
  Object.freeze(copied);
  const registryId = `isolated_test_${randomUUID()}`;
  const fingerprint =
    options.configurationFingerprint ??
    createHash("sha256").update(registryId).digest("hex");
  const registry = Object.freeze(
    Object.create(null, {
      verify: {
        value: <T = unknown>(
          verifierId: string,
          input: WebhookSignatureInput,
          now = new Date(),
        ): PendingWebhookVerification<T> => {
          const definition = copied[verifierId];
          if (!definition) {
            throw new UntrustedWebhookVerifierError(verifierId);
          }
          const candidate = verifyWebhookDefinition(
            definition,
            Object.freeze({ ...input }),
            new Date(now.getTime()),
            fingerprint,
          ) as PendingWebhookVerification<T>;
          isolatedTestCandidates.set(candidate as object, registryId);
          return candidate;
        },
      },
      accepts: {
        value: (candidate: unknown): candidate is PendingWebhookVerification =>
          Boolean(
            candidate &&
            typeof candidate === "object" &&
            isolatedTestCandidates.get(candidate) === registryId,
          ),
      },
      assertActive: {
        value: (candidate: PendingWebhookVerification): void => {
          if (isolatedTestCandidates.get(candidate as object) !== registryId) {
            throw new UntrustedWebhookVerifierError(candidate.verifierId);
          }
        },
      },
    }) as TrustedWebhookVerifierRegistry,
  );
  return registry;
}
