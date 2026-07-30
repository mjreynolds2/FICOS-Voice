export type ErrorRecoverability = "RETRYABLE" | "NON_RETRYABLE" | "UNKNOWN";

export type FicosErrorOptions = {
  machineCode: string;
  humanDescription: string;
  recoverability?: ErrorRecoverability;
  details?: Record<string, unknown>;
  cause?: unknown;
};

export class FicosError extends Error {
  readonly machineCode: string;
  readonly humanDescription: string;
  readonly recoverability: ErrorRecoverability;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(options: FicosErrorOptions) {
    super(options.humanDescription, { cause: options.cause });
    this.name = new.target.name;
    this.machineCode = options.machineCode;
    this.humanDescription = options.humanDescription;
    this.recoverability = options.recoverability ?? "UNKNOWN";
    this.details = Object.freeze({ ...options.details });
  }

  toJSON() {
    return {
      name: this.name,
      machineCode: this.machineCode,
      humanDescription: this.humanDescription,
      recoverability: this.recoverability,
      details: this.details,
    };
  }
}

export class ValidationError extends FicosError {
  constructor(
    message = "The request is invalid.",
    details?: Record<string, unknown>,
  ) {
    super({
      machineCode: "VALIDATION_ERROR",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
      details,
    });
  }
}

export class ConfigurationError extends FicosError {
  constructor(
    message = "Runtime configuration is invalid.",
    details?: Record<string, unknown>,
  ) {
    super({
      machineCode: "CONFIGURATION_ERROR",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
      details,
    });
  }
}

export class AuthenticationError extends FicosError {
  constructor(message = "Authentication is required.") {
    super({
      machineCode: "AUTHENTICATION_REQUIRED",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class AuthorizationError extends FicosError {
  constructor(message = "You are not authorized to perform this operation.") {
    super({
      machineCode: "AUTHORIZATION_DENIED",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class PolicyViolationError extends FicosError {
  constructor(message = "The operation violates an active policy.") {
    super({
      machineCode: "POLICY_VIOLATION",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class ConversationError extends FicosError {
  constructor(message = "The conversation operation could not be completed.") {
    super({
      machineCode: "CONVERSATION_ERROR",
      humanDescription: message,
      recoverability: "UNKNOWN",
    });
  }
}

export class PersistenceError extends FicosError {
  constructor(
    message = "The operation could not be persisted.",
    cause?: unknown,
  ) {
    super({
      machineCode: "PERSISTENCE_ERROR",
      humanDescription: message,
      recoverability: "RETRYABLE",
      cause,
    });
  }
}

export class RetryableError extends FicosError {
  constructor(
    machineCode: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super({
      machineCode,
      humanDescription: message,
      recoverability: "RETRYABLE",
      details,
    });
  }
}

export class InfrastructureContentionError extends RetryableError {
  constructor(operation: string) {
    super(
      "INFRASTRUCTURE_CONTENTION",
      "The local persistence operation remained busy after bounded retries.",
      { operation },
    );
  }
}

export class NonRetryableError extends FicosError {
  constructor(
    machineCode: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super({
      machineCode,
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
      details,
    });
  }
}

export class DuplicateLeadError extends FicosError {
  readonly leadId: string;

  constructor(leadId: string) {
    super({
      machineCode: "DUPLICATE_LEAD",
      humanDescription:
        "A matching active lead already exists for this agency.",
      recoverability: "NON_RETRYABLE",
      details: { leadId },
    });
    this.leadId = leadId;
  }
}

export class NotFoundError extends FicosError {
  constructor(message = "The requested record was not found.") {
    super({
      machineCode: "NOT_FOUND",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class ConflictError extends FicosError {
  constructor(message = "This record changed since it was loaded.") {
    super({
      machineCode: "CONFLICT",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class InvalidTransitionError extends FicosError {
  constructor(message = "The requested state transition is not allowed.") {
    super({
      machineCode: "INVALID_TRANSITION",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class InvalidApprovalDecisionError extends FicosError {
  constructor(message = "The requested approval decision is not allowed.") {
    super({
      machineCode: "INVALID_APPROVAL_DECISION",
      humanDescription: message,
      recoverability: "NON_RETRYABLE",
    });
  }
}

export class WebhookReplayDetectedError extends NonRetryableError {
  constructor() {
    super(
      "WEBHOOK_REPLAY_DETECTED",
      "The webhook was rejected because its signed request was already received.",
    );
  }
}

export class StaleJobLeaseError extends NonRetryableError {
  constructor(jobId: string) {
    super(
      "STALE_JOB_LEASE",
      "The job lease expired before the worker reported its result.",
      { jobId },
    );
  }
}

export class LostJobClaimError extends NonRetryableError {
  constructor(jobId: string) {
    super(
      "LOST_JOB_CLAIM",
      "The worker no longer owns the current fenced job claim.",
      { jobId },
    );
  }
}

export class InvalidMessageTransitionError extends NonRetryableError {
  constructor(messageId: string, from: string, to: string) {
    super(
      "INVALID_MESSAGE_TRANSITION",
      `Message transition from ${from} to ${to} is not allowed.`,
      { messageId, from, to },
    );
  }
}

export class RetryExhaustedError extends NonRetryableError {
  constructor(entityType: string, entityId: string) {
    super(
      "RETRY_EXHAUSTED",
      `${entityType} exhausted its allowed processing attempts.`,
      { entityType, entityId },
    );
  }
}

export class DuplicateIdempotentOperationError extends NonRetryableError {
  constructor(operation: string) {
    super(
      "DUPLICATE_IDEMPOTENT_OPERATION",
      "The idempotent operation was already accepted.",
      { operation },
    );
  }
}

export class MissingWebhookVerificationEvidenceError extends NonRetryableError {
  constructor() {
    super(
      "MISSING_WEBHOOK_VERIFICATION_EVIDENCE",
      "Verified webhook evidence is required for an execution-eligible inbox message.",
    );
  }
}

export class ForgedWebhookVerificationEvidenceError extends NonRetryableError {
  constructor() {
    super(
      "FORGED_WEBHOOK_VERIFICATION_EVIDENCE",
      "Webhook verification evidence was not issued by the trusted verifier.",
    );
  }
}

export class WebhookEvidenceMismatchError extends NonRetryableError {
  constructor(field: "provider" | "payload" | "providerEventId") {
    super(
      "WEBHOOK_EVIDENCE_MISMATCH",
      `Webhook verification evidence does not match the ${field}.`,
      { field },
    );
  }
}

export class LostOutboxDeliveryClaimError extends NonRetryableError {
  constructor(messageId: string) {
    super(
      "LOST_OUTBOX_DELIVERY_CLAIM",
      "The callback does not own the active outbox delivery claim.",
      { messageId },
    );
  }
}

export class StaleInboxClaimError extends NonRetryableError {
  constructor(messageId: string) {
    super(
      "STALE_INBOX_CLAIM",
      "The inbox processing lease expired before the worker reported its result.",
      { messageId },
    );
  }
}

export class LostInboxClaimError extends NonRetryableError {
  constructor(messageId: string) {
    super(
      "LOST_INBOX_CLAIM",
      "The callback does not own the active inbox processing claim.",
      { messageId },
    );
  }
}

export class AmbiguousInboxIdentityCollisionError extends NonRetryableError {
  constructor() {
    super(
      "AMBIGUOUS_IDENTITY_COLLISION",
      "Inbox identity selectors resolve to different or incompatible records.",
    );
  }
}

export class AmbiguousOutboxIdentityCollisionError extends NonRetryableError {
  constructor() {
    super(
      "AMBIGUOUS_OUTBOX_IDENTITY_COLLISION",
      "Outbox identity does not resolve to one tenant-scoped operation.",
    );
  }
}

export class UntrustedWebhookVerifierError extends NonRetryableError {
  constructor(verifierId?: string) {
    super(
      "UNTRUSTED_WEBHOOK_VERIFIER",
      "Webhook verification was not issued by the active trusted registry.",
      verifierId ? { verifierId } : undefined,
    );
  }
}

export class WebhookVerifierVersionMismatchError extends NonRetryableError {
  constructor(
    verifierId: string,
    candidateVersion: string,
    activeVersion: string,
  ) {
    super(
      "WEBHOOK_VERIFIER_VERSION_MISMATCH",
      "Webhook verification uses a verifier configuration version that is no longer active.",
      { verifierId, candidateVersion, activeVersion },
    );
  }
}

export class FatalStartupError extends NonRetryableError {
  constructor(
    message = "Production startup safety verification failed.",
    details?: Record<string, unknown>,
    machineCode = "FATAL_STARTUP_FAILURE",
  ) {
    super(machineCode, message, details);
  }
}

export class DatabaseOwnershipUnverifiableError extends FatalStartupError {
  constructor() {
    super(
      "Production database ownership could not be verified.",
      undefined,
      "DATABASE_OWNERSHIP_UNVERIFIABLE",
    );
  }
}

export class MessageNotYetScheduledError extends RetryableError {
  constructor(messageId: string, scheduledAt: Date) {
    super(
      "MESSAGE_NOT_YET_SCHEDULED",
      "The outbound message is not due for delivery.",
      { messageId, scheduledAt: scheduledAt.toISOString() },
    );
  }
}

export class InboxRetryNotDueError extends RetryableError {
  constructor(messageId: string, nextAttemptAt: Date) {
    super("INBOX_RETRY_NOT_DUE", "The inbound message retry is not due yet.", {
      messageId,
      nextAttemptAt: nextAttemptAt.toISOString(),
    });
  }
}
