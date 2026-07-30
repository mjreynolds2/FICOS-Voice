import { writeSync } from "node:fs";
import type { CorrelationIds } from "@/lib/observability/correlation";
import { getCorrelationIds } from "@/lib/observability/correlation";
import { FicosError } from "@/lib/commands/errors";

export type LogLevel = "debug" | "info" | "warn" | "error" | "fatal";

export const LOG_EVENTS = Object.freeze({
  SERVER_READY: "PRODUCTION_SERVER_READY",
  STARTUP_CHECKPOINT: "PRODUCTION_STARTUP_CHECKPOINT",
  SHUTDOWN_REQUESTED: "PRODUCTION_SHUTDOWN_REQUESTED",
  SHUTDOWN_COMPLETED: "PRODUCTION_SHUTDOWN_COMPLETED",
  BOOTSTRAP_FAILED: "PRODUCTION_BOOTSTRAP_FAILED",
  SHUTDOWN_STEP_FAILED: "PRODUCTION_SHUTDOWN_STEP_FAILED",
  SHUTDOWN_TIMED_OUT: "PRODUCTION_SHUTDOWN_TIMED_OUT",
  UNHANDLED_REJECTION: "PRODUCTION_UNHANDLED_REJECTION",
  UNCAUGHT_EXCEPTION: "PRODUCTION_UNCAUGHT_EXCEPTION",
  FATAL_HANDLER_FAILED: "PRODUCTION_FATAL_HANDLER_FAILED",
} as const);

export type LogEvent = (typeof LOG_EVENTS)[keyof typeof LOG_EVENTS];

const approvedEventRegistry = Object.freeze(
  Object.assign(
    Object.create(null) as Record<string, true>,
    Object.fromEntries(Object.values(LOG_EVENTS).map((event) => [event, true])),
  ),
);

const APPROVED_ERROR_CLASSES = new Set([
  "FicosError",
  "ValidationError",
  "ConfigurationError",
  "AuthenticationError",
  "AuthorizationError",
  "PolicyViolationError",
  "ConversationError",
  "PersistenceError",
  "RetryableError",
  "InfrastructureContentionError",
  "NonRetryableError",
  "DuplicateLeadError",
  "NotFoundError",
  "ConflictError",
  "InvalidTransitionError",
  "InvalidApprovalDecisionError",
  "WebhookReplayDetectedError",
  "StaleJobLeaseError",
  "LostJobClaimError",
  "InvalidMessageTransitionError",
  "RetryExhaustedError",
  "DuplicateIdempotentOperationError",
  "MissingWebhookVerificationEvidenceError",
  "ForgedWebhookVerificationEvidenceError",
  "WebhookEvidenceMismatchError",
  "LostOutboxDeliveryClaimError",
  "StaleInboxClaimError",
  "LostInboxClaimError",
  "AmbiguousInboxIdentityCollisionError",
  "AmbiguousOutboxIdentityCollisionError",
  "UntrustedWebhookVerifierError",
  "WebhookVerifierVersionMismatchError",
  "FatalStartupError",
  "DatabaseOwnershipUnverifiableError",
  "MessageNotYetScheduledError",
  "InboxRetryNotDueError",
  "ProviderError",
]);

const APPROVED_ERROR_CODES = new Set([
  "AMBIGUOUS_IDENTITY_COLLISION",
  "AMBIGUOUS_OUTBOX_IDENTITY_COLLISION",
  "AUTHENTICATION_REQUIRED",
  "AUTHORIZATION_DENIED",
  "CONFIGURATION_ERROR",
  "CONFLICT",
  "CONVERSATION_ERROR",
  "DATABASE_OWNERSHIP_UNVERIFIABLE",
  "DUPLICATE_IDEMPOTENT_OPERATION",
  "DUPLICATE_LEAD",
  "FATAL_STARTUP_FAILURE",
  "FORGED_WEBHOOK_VERIFICATION_EVIDENCE",
  "INBOX_RETRY_NOT_DUE",
  "INFRASTRUCTURE_CONTENTION",
  "INVALID_APPROVAL_DECISION",
  "INVALID_MESSAGE_TRANSITION",
  "INVALID_TRANSITION",
  "LOST_INBOX_CLAIM",
  "LOST_JOB_CLAIM",
  "LOST_OUTBOX_DELIVERY_CLAIM",
  "MESSAGE_NOT_YET_SCHEDULED",
  "MISSING_WEBHOOK_VERIFICATION_EVIDENCE",
  "NOT_FOUND",
  "PERSISTENCE_ERROR",
  "POLICY_VIOLATION",
  "RETRY_EXHAUSTED",
  "STALE_INBOX_CLAIM",
  "STALE_JOB_LEASE",
  "UNTRUSTED_WEBHOOK_VERIFIER",
  "VALIDATION_ERROR",
  "WEBHOOK_EVIDENCE_MISMATCH",
  "WEBHOOK_REPLAY_DETECTED",
  "WEBHOOK_VERIFIER_VERSION_MISMATCH",
  "PROVIDER_VALIDATION",
  "PROVIDER_AUTHENTICATION",
  "PROVIDER_AUTHORIZATION",
  "PROVIDER_NOT_FOUND",
  "PROVIDER_CONFLICT",
  "PROVIDER_RATE_LIMIT",
  "PROVIDER_PROVIDER_UNAVAILABLE",
  "PROVIDER_TIMEOUT",
  "PROVIDER_MAPPING_ERROR",
  "PROVIDER_UNKNOWN",
  "CLEANUP_OPERATION_FAILED",
  "CLEANUP_OPERATION_TIMED_OUT",
  "UNKNOWN_ERROR_CODE",
]);

const APPROVED_OPERATIONS = new Set([
  "server.listen",
  "startup.checkpoint",
  "server.shutdown",
  "listener.close",
  "application.close",
  "database.disconnect",
  "workers.stop",
  "observability.flush",
  "process.unhandledRejection",
  "process.uncaughtException",
]);
const APPROVED_STATUSES = new Set([
  "READY",
  "STARTED",
  "COMPLETED",
  "FAILED",
  "TIMED_OUT",
]);
const APPROVED_SIGNALS = new Set([
  "SIGINT",
  "SIGTERM",
  "UNHANDLED_REJECTION",
  "UNCAUGHT_EXCEPTION",
  "STARTUP_FAILURE",
]);
const APPROVED_PROVIDERS = new Set([
  "simulation",
  "CRM",
  "TELEPHONY",
  "REALTIME_VOICE",
]);
const APPROVED_RECOVERABILITY = new Set([
  "RETRYABLE",
  "NON_RETRYABLE",
  "UNKNOWN",
]);
const APPROVED_BOOLEAN_PATHS = new Set([
  "active",
  "completed",
  "enabled",
  "externalNetworkRequestSent",
  "externalProvidersConnected",
  "externalRequestSent",
  "failed",
  "readiness",
  "retryable",
  "simulation",
  "success",
]);
const APPROVED_NUMBER_PATHS = new Set([
  "attempt",
  "attemptCount",
  "count",
  "duration",
  "durationMs",
  "port",
  "retryCount",
  "statusCode",
  "version",
  "retry.attempt",
  "timing.durationMs",
]);
const APPROVED_ID_PREFIXES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    requestId: ["req_", "req-"],
    conversationId: ["conv_", "conv-"],
    traceId: ["trace_", "trace-"],
    agencyId: ["agency_", "agency-"],
    recordId: ["record_", "record-"],
  });
const SENSITIVE_CONTAINER_KEYS =
  /^(providerPayload|providerRequest|providerResponse|request|response|customer|metadata|details|context|body|cause|payload|transcript|notes)$/i;
const SENSITIVE_KEYS =
  /(secret|token|password|credential|api[_-]?key|authorization|cookie|signature|session|account|credit|dateofbirth|diagnosis|dob|driverlicense|financial|health|income|license|medical|message|notes|phone|policy|postal|description|ssn|statement|taxid|vin|zip)/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const MAX_DEPTH = 6;
const MAX_ENTRIES = 100;

export type LogRecord = {
  timestamp: string;
  level: LogLevel;
  component: string;
  requestId: string;
  conversationId: string;
  traceId: string;
  message: LogEvent | "UNAPPROVED_LOG_EVENT";
  data?: unknown;
};
export type LogSink = (record: LogRecord) => void;

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

function isApprovedLogEvent(value: unknown): value is LogEvent {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(approvedEventRegistry, value)
  );
}

export function sanitizeLogText(
  value: unknown,
): LogEvent | "UNAPPROVED_LOG_EVENT" {
  return isApprovedLogEvent(value) ? value : "UNAPPROVED_LOG_EVENT";
}

function redactedPrimitive(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return value;
  if (typeof value === "number" || typeof value === "bigint") {
    return "[REDACTED_NUMERIC_VALUE]";
  }
  if (typeof value === "boolean") return "[REDACTED_BOOLEAN_VALUE]";
  return "[REDACTED_SENSITIVE_TEXT]";
}

function safeInternalId(pathKey: string, value: string): string | undefined {
  const prefixes = APPROVED_ID_PREFIXES[pathKey];
  if (
    !prefixes ||
    !prefixes.some((prefix) => value.startsWith(prefix)) ||
    !/^[A-Za-z0-9_-]{5,100}$/.test(value) ||
    /\d{4}-\d{2}-\d{2}|(?:\d{3}-\d{2}-\d{4})|medical|cancer|diagnosis/i.test(
      value,
    )
  ) {
    return undefined;
  }
  return value;
}

function safeStringAtPath(pathKey: string, value: string): string | undefined {
  if (pathKey === "operation" && APPROVED_OPERATIONS.has(value)) return value;
  if (pathKey === "status" && APPROVED_STATUSES.has(value)) return value;
  if (pathKey === "signal" && APPROVED_SIGNALS.has(value)) return value;
  if (pathKey === "provider" && APPROVED_PROVIDERS.has(value)) return value;
  if (pathKey === "recoverability" && APPROVED_RECOVERABILITY.has(value)) {
    return value;
  }
  if (pathKey === "errorCode") return safeErrorCode(value);
  if (
    (pathKey === "timestamp" || pathKey === "occurredAt") &&
    ISO_TIMESTAMP.test(value) &&
    Number.isFinite(Date.parse(value))
  ) {
    return value;
  }
  return safeInternalId(pathKey, value);
}

function safeNumberAtPath(pathKey: string, value: number): number | undefined {
  return APPROVED_NUMBER_PATHS.has(pathKey) &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
    ? value
    : undefined;
}

function safeErrorClass(error: Error): string {
  const candidate =
    typeof error.name === "string" && APPROVED_ERROR_CLASSES.has(error.name)
      ? error.name
      : undefined;
  return candidate ?? "UNKNOWN_ERROR_CLASS";
}

function safeErrorCode(value: unknown): string {
  return typeof value === "string" && APPROVED_ERROR_CODES.has(value)
    ? value
    : "UNKNOWN_ERROR_CODE";
}

function ownDataEntries(value: object): Array<[string, unknown]> {
  const entries: Array<[string, unknown]> = [];
  for (const key of Object.getOwnPropertyNames(value).slice(0, MAX_ENTRIES)) {
    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(value, key);
    } catch {
      entries.push([key, "[REDACTED_ACCESSOR]"]);
      continue;
    }
    entries.push([
      key,
      descriptor && "value" in descriptor
        ? descriptor.value
        : "[REDACTED_ACCESSOR]",
    ]);
  }
  return entries;
}

function sanitizeError(
  value: Error,
  depth: number,
  ancestors: WeakSet<object>,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    errorClass: safeErrorClass(value),
    message: "[REDACTED_ERROR_MESSAGE]",
  };
  if (value instanceof FicosError) {
    fields.machineCode = safeErrorCode(value.machineCode);
    fields.recoverability = APPROVED_RECOVERABILITY.has(value.recoverability)
      ? value.recoverability
      : "UNKNOWN";
    fields.humanDescription = "[REDACTED_SENSITIVE_TEXT]";
    fields.details = sanitizeNode(
      value.details,
      ["details"],
      depth + 1,
      ancestors,
      true,
    );
  }
  if (value.cause !== undefined) {
    fields.cause =
      value.cause instanceof Error
        ? sanitizeNode(value.cause, ["cause"], depth + 1, ancestors, true)
        : redactedPrimitive(value.cause);
  }
  for (const [key, child] of ownDataEntries(value)) {
    if (
      ![
        "name",
        "message",
        "stack",
        "cause",
        "machineCode",
        "recoverability",
        "humanDescription",
        "details",
      ].includes(key)
    ) {
      fields[key] = sanitizeNode(
        child,
        ["error", key],
        depth + 1,
        ancestors,
        true,
      );
    }
  }
  return fields;
}

function sanitizeNode(
  value: unknown,
  path: string[],
  depth: number,
  ancestors: WeakSet<object>,
  sensitiveContext: boolean,
): unknown {
  const key = path.at(-1) ?? "";
  const pathKey = path.join(".");
  const sensitive =
    sensitiveContext ||
    SENSITIVE_CONTAINER_KEYS.test(key) ||
    SENSITIVE_KEYS.test(key);

  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean"
  ) {
    if (sensitive) return redactedPrimitive(value);
    if (typeof value === "string") {
      return safeStringAtPath(pathKey, value) ?? "[REDACTED_SENSITIVE_TEXT]";
    }
    if (typeof value === "number") {
      return safeNumberAtPath(pathKey, value) ?? "[REDACTED_NUMERIC_VALUE]";
    }
    if (typeof value === "boolean") {
      return APPROVED_BOOLEAN_PATHS.has(pathKey)
        ? value
        : "[REDACTED_BOOLEAN_VALUE]";
    }
    if (typeof value === "bigint") return "[REDACTED_NUMERIC_VALUE]";
    return value;
  }

  if (depth >= MAX_DEPTH) return "[MAX_DEPTH]";
  if (typeof value !== "object") return "[REDACTED_UNSUPPORTED_VALUE]";
  if (ancestors.has(value)) return "[CIRCULAR]";
  ancestors.add(value);
  try {
    if (value instanceof Error) {
      return sanitizeError(value, depth, ancestors);
    }
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_ENTRIES)
        .map((child, index) =>
          sanitizeNode(
            child,
            [...path, String(index)],
            depth + 1,
            ancestors,
            sensitive,
          ),
        );
    }
    return Object.fromEntries(
      ownDataEntries(value).map(([childKey, child]) => [
        childKey,
        sanitizeNode(
          child,
          [...path, childKey],
          depth + 1,
          ancestors,
          sensitive,
        ),
      ]),
    );
  } finally {
    ancestors.delete(value);
  }
}

export function sanitizeLogValue(value: unknown): unknown {
  try {
    return sanitizeNode(value, [], 0, new WeakSet(), false);
  } catch {
    return "[SANITIZATION_FAILED]";
  }
}

function standardOutput(record: LogRecord): void {
  try {
    writeSync(1, `${JSON.stringify(record)}\n`);
  } catch {
    // Operational logging is best effort. A closed collector must not alter
    // lifecycle state or trigger raw stream-error reporting.
  }
}

export class StructuredLogger {
  constructor(
    readonly component: string,
    private readonly minimumLevel: LogLevel = "info",
    private readonly sink: LogSink = standardOutput,
    private readonly correlation?: CorrelationIds,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  child(component: string, correlation?: CorrelationIds): StructuredLogger {
    return new StructuredLogger(
      `${this.component}.${component}`,
      this.minimumLevel,
      this.sink,
      correlation ?? this.correlation,
      this.clock,
    );
  }

  log(level: LogLevel, message: LogEvent, data?: unknown): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.minimumLevel]) return;
    const correlation = this.correlation ?? getCorrelationIds();
    this.sink({
      timestamp: this.clock().toISOString(),
      level,
      component: this.component,
      ...correlation,
      message: sanitizeLogText(message),
      ...(data === undefined ? {} : { data: sanitizeLogValue(data) }),
    });
  }

  debug(message: LogEvent, data?: unknown) {
    this.log("debug", message, data);
  }
  info(message: LogEvent, data?: unknown) {
    this.log("info", message, data);
  }
  warn(message: LogEvent, data?: unknown) {
    this.log("warn", message, data);
  }
  error(message: LogEvent, data?: unknown) {
    this.log("error", message, data);
  }
  fatal(message: LogEvent, data?: unknown) {
    this.log("fatal", message, data);
  }
}
