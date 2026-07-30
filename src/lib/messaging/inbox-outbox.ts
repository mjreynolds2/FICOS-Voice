import { createHash } from "node:crypto";
import {
  InboxAttemptOutcome,
  InboxProcessingStatus,
  MessageDeliveryStatus,
  Prisma,
  SystemAuditEventType,
  type InboxMessage,
  type OutboxMessage,
  type PrismaClient,
  type ProviderKind,
} from "@/generated/prisma/client";
import { asJson } from "@/lib/commands/audit";
import {
  AmbiguousInboxIdentityCollisionError,
  AmbiguousOutboxIdentityCollisionError,
  InboxRetryNotDueError,
  InvalidMessageTransitionError,
  LostInboxClaimError,
  LostOutboxDeliveryClaimError,
  MessageNotYetScheduledError,
  MissingWebhookVerificationEvidenceError,
  StaleInboxClaimError,
  UntrustedWebhookVerifierError,
} from "@/lib/commands/errors";
import { appendSystemAudit } from "@/lib/commands/system-audit";
import { calculateBackoff } from "@/lib/jobs/backoff";
import type { CorrelationIds } from "@/lib/observability/correlation";
import {
  sanitizePersistedHeaders,
  sanitizePersistenceValue,
  serializePersistenceSafeFailure,
} from "@/lib/privacy/persistence-sanitizer";
import { retrySqliteContention } from "@/lib/persistence/sqlite-contention";
import { secureId } from "@/lib/security/ids";
import {
  assertTrustedWebhookVerifierRegistry,
  canonicalPayloadHash,
  detachAndFreezeProcessingPayload,
  type PendingWebhookVerification,
  type TrustedWebhookVerifierRegistry,
  type WebhookSignatureInput,
} from "@/lib/webhooks/webhook-framework";

export { sanitizePersistedHeaders };

export function hashOperationalHeader(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function sanitizePersistedPayload(value: unknown): unknown {
  return sanitizePersistenceValue(value, { context: "provider" });
}

function agencyScopeKey(agencyId?: string): string {
  return agencyId ?? "__system__";
}

export type OutboxDeliveryClaim = Readonly<{
  messageId: string;
  workerId: string;
  claimToken: string;
  generation: number;
  attemptNumber: number;
  leaseExpiresAt: Date;
}>;

export type InboxProcessingClaim = Readonly<{
  messageId: string;
  workerId: string;
  claimToken: string;
  generation: number;
  attemptNumber: number;
  leaseExpiresAt: Date;
}>;

function isUniqueConstraint(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function messageCorrelation(
  message: Pick<
    InboxMessage | OutboxMessage,
    "requestId" | "conversationId" | "traceId"
  >,
): CorrelationIds {
  return {
    requestId: message.requestId,
    conversationId: message.conversationId,
    traceId: message.traceId,
  };
}

export class InboxOutboxService {
  constructor(
    private readonly db: PrismaClient,
    private readonly options: {
      outboxLeaseMs?: number;
      inboxLeaseMs?: number;
      baseBackoffMs?: number;
      contentionAttempts?: number;
      contentionBaseDelayMs?: number;
      verifierRegistry?: TrustedWebhookVerifierRegistry;
    } = {},
  ) {}

  private withContentionRetry<T>(
    operationName: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    return retrySqliteContention(operationName, operation, {
      attempts: this.options.contentionAttempts,
      baseDelayMs: this.options.contentionBaseDelayMs,
    });
  }

  async enqueueOutbound(input: {
    agencyId?: string;
    providerKind: ProviderKind;
    messageType: string;
    payload: unknown;
    headers?: Record<string, string>;
    idempotencyKey: string;
    correlation: CorrelationIds;
    scheduledAt?: Date;
    maxAttempts?: number;
  }) {
    try {
      return await this.withContentionRetry("outbox.enqueue", () =>
        this.db.$transaction(async (tx) => {
          const message = await tx.outboxMessage.create({
            data: {
              agencyId: input.agencyId,
              agencyScopeKey: agencyScopeKey(input.agencyId),
              providerKind: input.providerKind,
              messageType: input.messageType,
              payload: asJson(sanitizePersistedPayload(input.payload)),
              headers: asJson(sanitizePersistedHeaders(input.headers ?? {})),
              idempotencyKey: input.idempotencyKey,
              scheduledAt: input.scheduledAt ?? new Date(),
              maxAttempts: input.maxAttempts ?? 5,
              ...input.correlation,
            },
          });
          await appendSystemAudit(tx, {
            agencyId: input.agencyId,
            eventType: SystemAuditEventType.OUTBOX_ENQUEUED,
            component: "outbox",
            entityType: "OutboxMessage",
            entityId: message.id,
            summary:
              "Provider-neutral outbound message queued for future delivery.",
            correlation: input.correlation,
          });
          return { message, duplicate: false };
        }),
      );
    } catch (error) {
      if (!isUniqueConstraint(error)) throw error;
      const message = await this.db.outboxMessage.findUnique({
        where: {
          agencyScopeKey_providerKind_messageType_idempotencyKey: {
            agencyScopeKey: agencyScopeKey(input.agencyId),
            providerKind: input.providerKind,
            messageType: input.messageType,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (!message) throw new AmbiguousOutboxIdentityCollisionError();
      return { message, duplicate: true };
    }
  }

  /**
   * Records unverified provider input only as terminal rejected evidence.
   * Execution-eligible intake must use acceptVerifiedInbound/intakeWebhook.
   */
  async recordInbound(input: {
    agencyId?: string;
    providerKind: ProviderKind;
    externalEventId: string;
    eventType: string;
    payload: unknown;
    headers?: Record<string, string>;
    replayKey?: string;
    idempotencyKey: string;
    requireVerifiedEvidence?: boolean;
    correlation: CorrelationIds;
    maxAttempts?: number;
  }) {
    if (input.requireVerifiedEvidence) {
      throw new MissingWebhookVerificationEvidenceError();
    }
    try {
      return await this.withContentionRetry("inbox.reject", () =>
        this.db.$transaction(async (tx) => {
          const message = await tx.inboxMessage.create({
            data: {
              agencyId: input.agencyId,
              agencyScopeKey: agencyScopeKey(input.agencyId),
              providerKind: input.providerKind,
              externalEventId: input.externalEventId,
              eventType: input.eventType,
              payload: asJson(sanitizePersistedPayload(input.payload)),
              headers: asJson(sanitizePersistedHeaders(input.headers ?? {})),
              replayKey: input.replayKey ?? secureId("rejected"),
              idempotencyKey: input.idempotencyKey,
              signatureVerified: false,
              status: InboxProcessingStatus.REJECTED,
              maxAttempts: input.maxAttempts ?? 5,
              ...input.correlation,
            },
          });
          await appendSystemAudit(tx, {
            agencyId: input.agencyId,
            eventType: SystemAuditEventType.INBOX_RECEIVED,
            component: "inbox",
            entityType: "InboxMessage",
            entityId: message.id,
            summary: "Inbound provider event quarantined as unverified.",
            correlation: input.correlation,
          });
          return { message, duplicate: false };
        }),
      );
    } catch (error) {
      if (!isUniqueConstraint(error)) throw error;
      return {
        message: await this.resolveInboxIdentity(input),
        duplicate: true,
      };
    }
  }

  async intakeWebhook(input: {
    agencyId?: string;
    verifierId: string;
    request: WebhookSignatureInput;
    eventType: string;
    idempotencyKey: string;
    headers?: Record<string, string>;
    correlation: CorrelationIds;
    maxAttempts?: number;
    now?: Date;
  }) {
    const registry = this.options.verifierRegistry;
    if (!registry) throw new MissingWebhookVerificationEvidenceError();
    assertTrustedWebhookVerifierRegistry(registry);
    const verification = registry.verify(
      input.verifierId,
      input.request,
      input.now,
    );
    return this.acceptVerifiedInbound({
      agencyId: input.agencyId,
      verification,
      eventType: input.eventType,
      idempotencyKey: input.idempotencyKey,
      headers: input.headers,
      correlation: input.correlation,
      maxAttempts: input.maxAttempts,
    });
  }

  async acceptVerifiedInbound(input: {
    agencyId?: string;
    verification: PendingWebhookVerification;
    eventType: string;
    idempotencyKey: string;
    headers?: Record<string, string>;
    correlation: CorrelationIds;
    maxAttempts?: number;
  }) {
    const registry = this.options.verifierRegistry;
    if (!registry) {
      throw new UntrustedWebhookVerifierError(input.verification.verifierId);
    }
    assertTrustedWebhookVerifierRegistry(registry);
    registry.assertActive(input.verification);
    const processingPayload = detachAndFreezeProcessingPayload(
      input.verification.processingPayload,
    );
    if (
      canonicalPayloadHash(processingPayload) !==
      input.verification.processingPayloadHash
    ) {
      throw new UntrustedWebhookVerifierError(input.verification.verifierId);
    }
    const scope = agencyScopeKey(input.agencyId);
    const inboxId = secureId("inbox");
    const evidenceId = secureId("whv");
    const replayRecordId = secureId("replay");
    const receiptId = secureId("receipt");
    const intakeNonce = secureId("intake");
    try {
      return await this.withContentionRetry("inbox.accept", () =>
        this.db.$transaction(async (tx) => {
          const registration =
            await tx.trustedWebhookVerifierRegistration.findUnique({
              where: {
                verifierId_configVersion: {
                  verifierId: input.verification.verifierId,
                  configVersion: input.verification.verifierConfigVersion,
                },
              },
            });
          if (
            !registration?.enabled ||
            registration.providerKind !== input.verification.provider ||
            registration.configurationFingerprint !==
              input.verification.configurationFingerprint
          ) {
            throw new UntrustedWebhookVerifierError(
              input.verification.verifierId,
            );
          }
          await tx.webhookReplayRecord.create({
            data: {
              id: replayRecordId,
              agencyScopeKey: scope,
              providerKind: input.verification.provider,
              verifierId: input.verification.verifierId,
              verifierConfigVersion: input.verification.verifierConfigVersion,
              replayKey: input.verification.replayIdentity,
              signatureHash: input.verification.signatureHash,
              expiresAt: new Date(input.verification.replayExpiresAt),
            },
          });
          await tx.webhookVerificationEvidence.create({
            data: {
              id: evidenceId,
              agencyId: input.agencyId,
              agencyScopeKey: scope,
              providerKind: input.verification.provider,
              providerEventId: input.verification.providerEventId,
              verifierId: input.verification.verifierId,
              verifierConfigVersion: input.verification.verifierConfigVersion,
              configurationFingerprint:
                input.verification.configurationFingerprint,
              signatureVersion: input.verification.signatureVersion,
              signedTimestamp: new Date(input.verification.signedTimestamp),
              exactSignedPayloadHash: input.verification.exactSignedPayloadHash,
              processingPayloadHash: input.verification.processingPayloadHash,
              replayIdentity: input.verification.replayIdentity,
              inboxBindingId: inboxId,
              intakeNonce,
              verifiedAt: new Date(input.verification.verifiedAt),
            },
          });
          await tx.webhookIntakeReceipt.create({
            data: {
              id: receiptId,
              agencyId: input.agencyId,
              agencyScopeKey: scope,
              providerKind: input.verification.provider,
              externalEventId: input.verification.providerEventId,
              replayRecordId,
              verificationEvidenceId: evidenceId,
              inboxId,
              verifierId: input.verification.verifierId,
              verifierConfigVersion: input.verification.verifierConfigVersion,
              configurationFingerprint:
                input.verification.configurationFingerprint,
              exactSignedPayloadHash: input.verification.exactSignedPayloadHash,
              processingPayloadHash: input.verification.processingPayloadHash,
              replayIdentity: input.verification.replayIdentity,
              intakeNonce,
            },
          });
          const message = await tx.inboxMessage.create({
            data: {
              id: inboxId,
              agencyId: input.agencyId,
              agencyScopeKey: scope,
              providerKind: input.verification.provider,
              externalEventId: input.verification.providerEventId,
              eventType: input.eventType,
              payload: asJson(processingPayload),
              headers: asJson(sanitizePersistedHeaders(input.headers ?? {})),
              status: InboxProcessingStatus.VALIDATED,
              signatureVerified: true,
              verificationEvidenceId: evidenceId,
              intakeReceiptId: receiptId,
              verifierId: input.verification.verifierId,
              verifierConfigVersion: input.verification.verifierConfigVersion,
              exactSignedPayloadHash: input.verification.exactSignedPayloadHash,
              processingPayloadHash: input.verification.processingPayloadHash,
              evidenceReplayIdentity: input.verification.replayIdentity,
              replayKey: input.verification.replayIdentity,
              idempotencyKey: input.idempotencyKey,
              maxAttempts: input.maxAttempts ?? 5,
              ...input.correlation,
            },
          });
          await appendSystemAudit(tx, {
            agencyId: input.agencyId,
            eventType: SystemAuditEventType.INBOX_RECEIVED,
            component: "inbox",
            entityType: "InboxMessage",
            entityId: message.id,
            summary:
              "Inbound provider event accepted with transaction-bound verification evidence.",
            metadata: {
              verifierId: input.verification.verifierId,
              verifierConfigVersion: input.verification.verifierConfigVersion,
              provider: input.verification.provider,
            },
            correlation: input.correlation,
          });
          return { message, duplicate: false };
        }),
      );
    } catch (error) {
      if (!isUniqueConstraint(error)) throw error;
      const existing = await this.resolveInboxIdentity({
        agencyId: input.agencyId,
        providerKind: input.verification.provider,
        externalEventId: input.verification.providerEventId,
        idempotencyKey: input.idempotencyKey,
      });
      if (
        existing.exactSignedPayloadHash !==
          input.verification.exactSignedPayloadHash ||
        existing.processingPayloadHash !==
          input.verification.processingPayloadHash ||
        existing.evidenceReplayIdentity !== input.verification.replayIdentity ||
        existing.verifierId !== input.verification.verifierId ||
        existing.verifierConfigVersion !==
          input.verification.verifierConfigVersion ||
        (
          await this.db.webhookIntakeReceipt.findUnique({
            where: { inboxId: existing.id },
            select: { configurationFingerprint: true },
          })
        )?.configurationFingerprint !==
          input.verification.configurationFingerprint
      ) {
        throw new AmbiguousInboxIdentityCollisionError();
      }
      return { message: existing, duplicate: true };
    }
  }

  async removeExpiredWebhookReplays(now = new Date()): Promise<number> {
    return (
      await this.db.webhookReplayRecord.deleteMany({
        where: { expiresAt: { lt: now }, intakeReceipt: null },
      })
    ).count;
  }

  async beginOutboundDelivery(id: string, workerId: string, now = new Date()) {
    return this.withContentionRetry("outbox.claim", async () => {
      const message = await this.db.outboxMessage.findUniqueOrThrow({
        where: { id },
      });
      const eligible: MessageDeliveryStatus[] = [
        MessageDeliveryStatus.PENDING,
        MessageDeliveryStatus.RETRY_SCHEDULED,
      ];
      if (!eligible.includes(message.status)) {
        await this.rejectTransition(
          message,
          message.status,
          MessageDeliveryStatus.PROCESSING,
        );
      }
      if (message.scheduledAt > now) {
        throw new MessageNotYetScheduledError(id, message.scheduledAt);
      }
      const claimToken = secureId("delivery");
      const leaseExpiresAt = new Date(
        now.getTime() + (this.options.outboxLeaseMs ?? 30_000),
      );
      const updated = await this.db.outboxMessage.updateMany({
        where: {
          id,
          status: message.status,
          scheduledAt: { lte: now },
          attemptCount: message.attemptCount,
          deliveryGeneration: message.deliveryGeneration,
          deliveryClaimToken: null,
        },
        data: {
          status: MessageDeliveryStatus.PROCESSING,
          deliveryClaimToken: claimToken,
          deliveryGeneration: { increment: 1 },
          deliveryWorkerId: workerId,
          deliveryStartedAt: now,
          deliveryLeaseExpiresAt: leaseExpiresAt,
        },
      });
      if (updated.count !== 1) throw new LostOutboxDeliveryClaimError(id);
      const claimed = await this.db.outboxMessage.findUniqueOrThrow({
        where: { id },
      });
      return {
        message: claimed,
        claim: Object.freeze({
          messageId: id,
          workerId,
          claimToken,
          generation: claimed.deliveryGeneration,
          attemptNumber: claimed.attemptCount + 1,
          leaseExpiresAt,
        }),
      };
    });
  }

  async markOutboundDelivered(
    id: string,
    claim: OutboxDeliveryClaim,
    now = new Date(),
  ) {
    return this.withContentionRetry("outbox.deliver", async () => {
      const message = await this.db.outboxMessage.findUniqueOrThrow({
        where: { id },
      });
      if (message.status === MessageDeliveryStatus.DELIVERED) {
        if (this.outboxClaimMatches(message, claim)) return message;
        throw new LostOutboxDeliveryClaimError(id);
      }
      this.assertOutboxClaim(message, claim, now);
      return this.db.$transaction(async (tx) => {
        const updated = await tx.outboxMessage.updateMany({
          where: {
            id: message.id,
            status: MessageDeliveryStatus.PROCESSING,
            deliveryClaimToken: claim.claimToken,
            deliveryGeneration: claim.generation,
            deliveryWorkerId: claim.workerId,
            deliveryLeaseExpiresAt: { gt: now },
            attemptCount: claim.attemptNumber - 1,
          },
          data: {
            status: MessageDeliveryStatus.DELIVERED,
            deliveredAt: now,
            attemptCount: { increment: 1 },
          },
        });
        if (updated.count !== 1) {
          const current = await tx.outboxMessage.findUniqueOrThrow({
            where: { id },
          });
          if (
            current.status === MessageDeliveryStatus.DELIVERED &&
            this.outboxClaimMatches(current, claim)
          ) {
            return current;
          }
          throw new LostOutboxDeliveryClaimError(id);
        }
        const delivered = await tx.outboxMessage.findUniqueOrThrow({
          where: { id },
        });
        await appendSystemAudit(tx, {
          agencyId: delivered.agencyId ?? undefined,
          eventType: SystemAuditEventType.OUTBOX_DELIVERED,
          component: "outbox",
          entityType: "OutboxMessage",
          entityId: id,
          summary: "Outbound message delivery was acknowledged.",
          metadata: {
            attemptNumber: claim.attemptNumber,
            deliveryGeneration: claim.generation,
          },
          correlation: messageCorrelation(delivered),
        });
        return delivered;
      });
    });
  }

  async markOutboundFailed(
    id: string,
    claim: OutboxDeliveryClaim,
    error: { code: string; message: string; retryable: boolean },
    now = new Date(),
  ) {
    return this.withContentionRetry("outbox.fail", async () => {
      const message = await this.db.outboxMessage.findUniqueOrThrow({
        where: { id },
      });
      this.assertOutboxClaim(message, claim, now);
      const failed = await this.finishOutboundFailure(
        message,
        claim,
        error,
        now,
      );
      if (!failed) throw new LostOutboxDeliveryClaimError(id);
      return failed;
    });
  }

  async recoverExpiredOutboxClaims(now = new Date()): Promise<number> {
    const expired = await this.withContentionRetry("outbox.recovery.scan", () =>
      this.db.outboxMessage.findMany({
        where: {
          status: MessageDeliveryStatus.PROCESSING,
          deliveryLeaseExpiresAt: { lte: now },
        },
        orderBy: [{ deliveryLeaseExpiresAt: "asc" }, { id: "asc" }],
      }),
    );
    let recovered = 0;
    for (const message of expired) {
      const claim: OutboxDeliveryClaim = {
        messageId: message.id,
        workerId: message.deliveryWorkerId ?? "unknown-worker",
        claimToken: message.deliveryClaimToken ?? "missing-token",
        generation: message.deliveryGeneration,
        attemptNumber: message.attemptCount + 1,
        leaseExpiresAt: message.deliveryLeaseExpiresAt ?? now,
      };
      const changed = await this.finishOutboundFailure(
        message,
        claim,
        {
          code: "DELIVERY_LEASE_EXPIRED",
          message: "The outbox delivery lease expired before acknowledgement.",
          retryable: true,
        },
        now,
        true,
      );
      if (changed) recovered += 1;
    }
    return recovered;
  }

  private async finishOutboundFailure(
    message: OutboxMessage,
    claim: OutboxDeliveryClaim,
    error: { code: string; message: string; retryable: boolean },
    now: Date,
    recoveringExpiredLease = false,
  ): Promise<OutboxMessage | false> {
    if (!recoveringExpiredLease) this.assertOutboxClaim(message, claim, now);
    const safeFailure = serializePersistenceSafeFailure(error);
    const retry = error.retryable && claim.attemptNumber < message.maxAttempts;
    const target = retry
      ? MessageDeliveryStatus.RETRY_SCHEDULED
      : MessageDeliveryStatus.DEAD_LETTER;
    const retryAt = retry
      ? new Date(
          now.getTime() +
            calculateBackoff(claim.attemptNumber, {
              baseDelayMs: this.options.baseBackoffMs ?? 1000,
            }),
        )
      : undefined;
    return this.withContentionRetry("outbox.recovery", () =>
      this.db.$transaction(async (tx) => {
        const updated = await tx.outboxMessage.updateMany({
          where: {
            id: message.id,
            status: MessageDeliveryStatus.PROCESSING,
            deliveryClaimToken: claim.claimToken,
            deliveryGeneration: claim.generation,
            deliveryWorkerId: claim.workerId,
            deliveryLeaseExpiresAt: recoveringExpiredLease
              ? { lte: now }
              : { gt: now },
            attemptCount: claim.attemptNumber - 1,
          },
          data: {
            attemptCount: { increment: 1 },
            status: target,
            scheduledAt: retryAt,
            deliveryClaimToken: null,
            deliveryWorkerId: null,
            deliveryStartedAt: null,
            deliveryLeaseExpiresAt: null,
            lastErrorCode:
              error.retryable && !retry
                ? "RETRY_EXHAUSTED"
                : safeFailure.machineCode,
            lastErrorMessage: safeFailure.summary,
            lastErrorFingerprint: safeFailure.diagnosticFingerprint,
          },
        });
        if (updated.count !== 1) {
          if (recoveringExpiredLease) return false;
          throw new LostOutboxDeliveryClaimError(message.id);
        }
        const failed = await tx.outboxMessage.findUniqueOrThrow({
          where: { id: message.id },
        });
        await appendSystemAudit(tx, {
          agencyId: failed.agencyId ?? undefined,
          eventType: retry
            ? SystemAuditEventType.OUTBOX_RETRIED
            : SystemAuditEventType.OUTBOX_DEAD_LETTERED,
          component: "outbox",
          entityType: "OutboxMessage",
          entityId: message.id,
          summary: retry
            ? "Outbound message scheduled for retry."
            : "Outbound message reached a terminal failure state.",
          metadata: {
            attemptNumber: claim.attemptNumber,
            deliveryGeneration: claim.generation,
            errorCode: safeFailure.machineCode,
            recoveredExpiredLease: recoveringExpiredLease,
          },
          correlation: messageCorrelation(failed),
        });
        return failed;
      }),
    );
  }

  async beginInboundProcessing(id: string, workerId: string, now = new Date()) {
    return this.withContentionRetry("inbox.claim", async () => {
      const message = await this.db.inboxMessage.findUniqueOrThrow({
        where: { id },
      });
      const eligibleStatus =
        message.status === InboxProcessingStatus.VALIDATED ||
        message.status === InboxProcessingStatus.RETRY_SCHEDULED;
      if (
        eligibleStatus &&
        (!message.signatureVerified || !message.verificationEvidenceId)
      ) {
        await this.auditRejectedMessageTransition(
          message,
          message.status,
          InboxProcessingStatus.PROCESSING,
          "MISSING_WEBHOOK_VERIFICATION_EVIDENCE",
        );
        throw new MissingWebhookVerificationEvidenceError();
      }
      if (!eligibleStatus) {
        await this.rejectTransition(
          message,
          message.status,
          InboxProcessingStatus.PROCESSING,
        );
      }
      if (
        message.status === InboxProcessingStatus.RETRY_SCHEDULED &&
        (!message.nextAttemptAt || message.nextAttemptAt > now)
      ) {
        throw new InboxRetryNotDueError(
          id,
          message.nextAttemptAt ?? new Date(8640000000000000),
        );
      }
      const claimToken = secureId("inbox");
      const leaseExpiresAt = new Date(
        now.getTime() + (this.options.inboxLeaseMs ?? 30_000),
      );
      const dueCondition =
        message.status === InboxProcessingStatus.RETRY_SCHEDULED
          ? { nextAttemptAt: { lte: now } }
          : {};
      const result = await this.db.inboxMessage.updateMany({
        where: {
          id,
          signatureVerified: true,
          verificationEvidenceId: { not: null },
          status: message.status,
          attemptCount: message.attemptCount,
          processingGeneration: message.processingGeneration,
          processingClaimToken: null,
          ...dueCondition,
        },
        data: {
          status: InboxProcessingStatus.PROCESSING,
          processingClaimToken: claimToken,
          processingResultClaimToken: null,
          processingGeneration: { increment: 1 },
          processingWorkerId: workerId,
          processingStartedAt: now,
          processingLeaseExpiresAt: leaseExpiresAt,
        },
      });
      if (result.count !== 1) throw new LostInboxClaimError(id);
      const claimed = await this.db.inboxMessage.findUniqueOrThrow({
        where: { id },
      });
      return {
        message: claimed,
        claim: Object.freeze({
          messageId: id,
          workerId,
          claimToken,
          generation: claimed.processingGeneration,
          attemptNumber: claimed.attemptCount + 1,
          leaseExpiresAt,
        }),
      };
    });
  }

  async markInboundProcessed(
    id: string,
    claim: InboxProcessingClaim,
    now = new Date(),
  ) {
    return this.withContentionRetry("inbox.complete", async () => {
      const message = await this.db.inboxMessage.findUniqueOrThrow({
        where: { id },
      });
      this.assertInboxClaim(message, claim, now);
      return this.db.$transaction(async (tx) => {
        const updated = await tx.inboxMessage.updateMany({
          where: {
            id,
            signatureVerified: true,
            verificationEvidenceId: { not: null },
            status: InboxProcessingStatus.PROCESSING,
            processingClaimToken: claim.claimToken,
            processingGeneration: claim.generation,
            processingWorkerId: claim.workerId,
            processingLeaseExpiresAt: { gt: now },
            attemptCount: claim.attemptNumber - 1,
          },
          data: {
            status: InboxProcessingStatus.PROCESSED,
            processedAt: now,
            attemptCount: { increment: 1 },
            processingClaimToken: null,
            processingResultClaimToken: claim.claimToken,
            processingWorkerId: null,
            processingStartedAt: null,
            processingLeaseExpiresAt: null,
          },
        });
        if (updated.count !== 1) throw new LostInboxClaimError(id);
        await tx.inboxMessageAttempt.create({
          data: {
            inboxMessageId: id,
            attemptNumber: claim.attemptNumber,
            startedAt: message.processingStartedAt ?? now,
            completedAt: now,
            outcome: InboxAttemptOutcome.PROCESSED,
          },
        });
        return tx.inboxMessage.findUniqueOrThrow({ where: { id } });
      });
    });
  }

  async markInboundFailed(
    id: string,
    claim: InboxProcessingClaim,
    error: { code: string; message: string; retryable: boolean },
    now = new Date(),
  ) {
    return this.withContentionRetry("inbox.fail", async () => {
      const message = await this.db.inboxMessage.findUniqueOrThrow({
        where: { id },
      });
      this.assertInboxClaim(message, claim, now);
      return this.finishInboxFailure(message, claim, error, now);
    });
  }

  async recoverExpiredInboxClaims(now = new Date()): Promise<number> {
    const expired = await this.withContentionRetry("inbox.recovery.scan", () =>
      this.db.inboxMessage.findMany({
        where: {
          status: InboxProcessingStatus.PROCESSING,
          processingLeaseExpiresAt: { lte: now },
        },
        orderBy: [{ processingLeaseExpiresAt: "asc" }, { id: "asc" }],
      }),
    );
    let recovered = 0;
    for (const message of expired) {
      const claim: InboxProcessingClaim = {
        messageId: message.id,
        workerId: message.processingWorkerId ?? "unknown-worker",
        claimToken: message.processingClaimToken ?? "missing-token",
        generation: message.processingGeneration,
        attemptNumber: message.attemptCount + 1,
        leaseExpiresAt: message.processingLeaseExpiresAt ?? now,
      };
      const changed = await this.finishInboxFailure(
        message,
        claim,
        {
          code: "LEASE_EXPIRED",
          message: "The inbox processing lease expired before completion.",
          retryable: true,
        },
        now,
        true,
      );
      if (changed) recovered += 1;
    }
    return recovered;
  }

  private async resolveInboxIdentity(input: {
    agencyId?: string;
    providerKind: ProviderKind;
    externalEventId: string;
    idempotencyKey: string;
  }): Promise<InboxMessage> {
    const scope = agencyScopeKey(input.agencyId);
    const [byIdempotency, byProviderEvent] = await Promise.all([
      this.db.inboxMessage.findUnique({
        where: {
          agencyScopeKey_idempotencyKey: {
            agencyScopeKey: scope,
            idempotencyKey: input.idempotencyKey,
          },
        },
      }),
      this.db.inboxMessage.findUnique({
        where: {
          agencyScopeKey_providerKind_externalEventId: {
            agencyScopeKey: scope,
            providerKind: input.providerKind,
            externalEventId: input.externalEventId,
          },
        },
      }),
    ]);
    if (
      byIdempotency &&
      byProviderEvent &&
      byIdempotency.id === byProviderEvent.id
    ) {
      return byIdempotency;
    }
    if (byIdempotency || byProviderEvent) {
      throw new AmbiguousInboxIdentityCollisionError();
    }
    throw new AmbiguousInboxIdentityCollisionError();
  }

  private async finishInboxFailure(
    message: InboxMessage,
    claim: InboxProcessingClaim,
    error: { code: string; message: string; retryable: boolean },
    now: Date,
    recoveringExpiredLease = false,
  ): Promise<InboxMessage | false> {
    if (!recoveringExpiredLease) this.assertInboxClaim(message, claim, now);
    const safeFailure = serializePersistenceSafeFailure(error);
    const retry = error.retryable && claim.attemptNumber < message.maxAttempts;
    const target = retry
      ? InboxProcessingStatus.RETRY_SCHEDULED
      : InboxProcessingStatus.DEAD_LETTER;
    const retryAt = retry
      ? new Date(
          now.getTime() +
            calculateBackoff(claim.attemptNumber, {
              baseDelayMs: this.options.baseBackoffMs ?? 1000,
            }),
        )
      : undefined;
    return this.withContentionRetry("inbox.recovery", () =>
      this.db.$transaction(async (tx) => {
        const updated = await tx.inboxMessage.updateMany({
          where: {
            id: message.id,
            signatureVerified: true,
            verificationEvidenceId: { not: null },
            status: InboxProcessingStatus.PROCESSING,
            processingClaimToken: claim.claimToken,
            processingGeneration: claim.generation,
            processingWorkerId: claim.workerId,
            processingLeaseExpiresAt: recoveringExpiredLease
              ? { lte: now }
              : { gt: now },
            attemptCount: claim.attemptNumber - 1,
          },
          data: {
            attemptCount: { increment: 1 },
            status: target,
            nextAttemptAt: retryAt,
            processingClaimToken: null,
            processingResultClaimToken: claim.claimToken,
            processingWorkerId: null,
            processingStartedAt: null,
            processingLeaseExpiresAt: null,
            failureCode:
              error.retryable && !retry
                ? "RETRY_EXHAUSTED"
                : safeFailure.machineCode,
            failureMessage: safeFailure.summary,
            failureFingerprint: safeFailure.diagnosticFingerprint,
          },
        });
        if (updated.count !== 1) {
          if (recoveringExpiredLease) return false;
          throw new LostInboxClaimError(message.id);
        }
        await tx.inboxMessageAttempt.create({
          data: {
            inboxMessageId: message.id,
            attemptNumber: claim.attemptNumber,
            startedAt: message.processingStartedAt ?? now,
            completedAt: now,
            outcome: retry
              ? InboxAttemptOutcome.RETRY_SCHEDULED
              : InboxAttemptOutcome.DEAD_LETTERED,
            errorCode: safeFailure.machineCode,
            errorMessage: safeFailure.summary,
            errorFingerprint: safeFailure.diagnosticFingerprint,
            retryAt,
          },
        });
        const failed = await tx.inboxMessage.findUniqueOrThrow({
          where: { id: message.id },
        });
        await appendSystemAudit(tx, {
          agencyId: failed.agencyId ?? undefined,
          eventType: retry
            ? SystemAuditEventType.INBOX_RETRIED
            : SystemAuditEventType.INBOX_DEAD_LETTERED,
          component: recoveringExpiredLease ? "inbox.recovery" : "inbox",
          entityType: "InboxMessage",
          entityId: message.id,
          summary: retry
            ? "Inbound message scheduled for retry."
            : "Inbound message reached a terminal failure state.",
          metadata: {
            attemptNumber: claim.attemptNumber,
            processingGeneration: claim.generation,
            errorCode: safeFailure.machineCode,
            recoveredExpiredLease: recoveringExpiredLease,
          },
          correlation: messageCorrelation(failed),
        });
        return failed;
      }),
    );
  }

  private outboxClaimMatches(
    message: OutboxMessage,
    claim: OutboxDeliveryClaim,
  ): boolean {
    return (
      claim.messageId === message.id &&
      message.deliveryClaimToken === claim.claimToken &&
      message.deliveryGeneration === claim.generation &&
      message.deliveryWorkerId === claim.workerId &&
      message.attemptCount === claim.attemptNumber
    );
  }

  private assertOutboxClaim(
    message: OutboxMessage,
    claim: OutboxDeliveryClaim,
    now: Date,
  ): void {
    if (
      message.status !== MessageDeliveryStatus.PROCESSING ||
      claim.messageId !== message.id ||
      message.deliveryClaimToken !== claim.claimToken ||
      message.deliveryGeneration !== claim.generation ||
      message.deliveryWorkerId !== claim.workerId ||
      message.attemptCount !== claim.attemptNumber - 1 ||
      !message.deliveryLeaseExpiresAt ||
      message.deliveryLeaseExpiresAt <= now
    ) {
      throw new LostOutboxDeliveryClaimError(message.id);
    }
  }

  private assertInboxClaim(
    message: InboxMessage,
    claim: InboxProcessingClaim,
    now: Date,
  ): void {
    if (
      message.status !== InboxProcessingStatus.PROCESSING ||
      claim.messageId !== message.id ||
      message.processingClaimToken !== claim.claimToken ||
      message.processingGeneration !== claim.generation ||
      message.processingWorkerId !== claim.workerId ||
      message.attemptCount !== claim.attemptNumber - 1
    ) {
      throw new LostInboxClaimError(message.id);
    }
    if (
      !message.processingLeaseExpiresAt ||
      message.processingLeaseExpiresAt <= now
    ) {
      throw new StaleInboxClaimError(message.id);
    }
  }

  private async rejectTransition(
    message: InboxMessage | OutboxMessage,
    from: string,
    to: string,
  ): Promise<never> {
    await this.auditRejectedMessageTransition(message, from, to);
    throw new InvalidMessageTransitionError(message.id, from, to);
  }

  private async auditRejectedMessageTransition(
    message: InboxMessage | OutboxMessage,
    from: string,
    to: string,
    reasonCode = "INVALID_MESSAGE_TRANSITION",
  ): Promise<void> {
    await appendSystemAudit(this.db, {
      agencyId: message.agencyId ?? undefined,
      eventType: SystemAuditEventType.MESSAGE_TRANSITION_REJECTED,
      component: "messaging",
      entityType:
        "signatureVerified" in message ? "InboxMessage" : "OutboxMessage",
      entityId: message.id,
      summary: `Rejected message transition from ${from} to ${to}.`,
      metadata: {
        from,
        to,
        reasonCode,
        signatureVerified:
          "signatureVerified" in message
            ? message.signatureVerified
            : undefined,
      },
      correlation: messageCorrelation(message),
    });
  }
}
