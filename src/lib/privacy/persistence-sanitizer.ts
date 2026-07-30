import { createHash } from "node:crypto";
import { FicosError } from "@/lib/commands/errors";
import { sanitizeTranscript } from "@/lib/privacy/pii";

const SAFE_HEADERS = new Set([
  "content-type",
  "user-agent",
  "x-provider-event-type",
  "x-provider-request-id",
  "x-request-id",
  "x-correlation-id",
  "traceparent",
  "tracestate",
]);
const SENSITIVE_QUERY_KEYS = new Set([
  "accesstoken",
  "apikey",
  "authorization",
  "code",
  "credential",
  "password",
  "refreshtoken",
  "secret",
  "session",
  "signature",
  "token",
]);
const CREDENTIAL_KEYS = new Set([
  ...SENSITIVE_QUERY_KEYS,
  "authtoken",
  "bearertoken",
  "connectionstring",
  "cookie",
  "credentials",
  "proxyauthorization",
  "sessionid",
  "setcookie",
  "signingsecret",
  "webhooksignature",
]);
const SENSITIVE_TEXT_KEYS = new Set([
  "address",
  "account",
  "accountnumber",
  "body",
  "city",
  "completion",
  "conversation",
  "customermessage",
  "customertext",
  "dateofbirth",
  "description",
  "driverlicense",
  "email",
  "employer",
  "financial",
  "firstname",
  "fullname",
  "failuremessage",
  "failurereason",
  "health",
  "humandescription",
  "medical",
  "message",
  "name",
  "notes",
  "occupation",
  "pii",
  "prompt",
  "providerpayload",
  "providerrequest",
  "providerresponse",
  "rawmessage",
  "reason",
  "requestbody",
  "responsebody",
  "statement",
  "transcript",
  "usermessage",
  "utterance",
  "value",
  "vin",
  "lastname",
  "phone",
  "phonenumber",
  "policynumber",
  "postalcode",
  "socialsecurity",
  "ssn",
  "zipcode",
  "zip",
]);
const OPERATIONAL_STRING_KEYS = new Set([
  "action",
  "agencyscopekey",
  "category",
  "code",
  "command",
  "component",
  "configurationfingerprint",
  "disposition",
  "eventtype",
  "failurecode",
  "id",
  "idempotencykey",
  "jobtype",
  "kind",
  "machinecode",
  "messagetype",
  "method",
  "operation",
  "outcome",
  "provider",
  "providerkind",
  "queuename",
  "replayidentity",
  "requestid",
  "conversationid",
  "traceid",
  "routingcategory",
  "scope",
  "scopekey",
  "status",
  "timezone",
  "type",
  "version",
  "verifierid",
  "verifierconfigversion",
]);
const MAX_DEPTH = 8;
const MAX_ENTRIES = 200;
const MAX_STRING_LENGTH = 10_000;
const MAX_SERIALIZED_JSON_LENGTH = 20_000;
const OPERATIONAL_NUMBER_KEYS = new Set([
  "attempt",
  "attemptcount",
  "attemptnumber",
  "count",
  "duration",
  "durationms",
  "generation",
  "maxattempts",
  "port",
  "priority",
  "statuscode",
  "timestamp",
  "toleranceseconds",
  "version",
]);
const OPERATIONAL_BOOLEAN_KEYS = new Set([
  "active",
  "approved",
  "cancelled",
  "completed",
  "duplicate",
  "enabled",
  "externalnetworkrequestsent",
  "externalprovidersconnected",
  "externalrequestsent",
  "failed",
  "legalhold",
  "productionapproved",
  "readiness",
  "redacted",
  "retryable",
  "signatureverified",
  "simulation",
  "success",
]);

export type PersistenceContext =
  "general" | "provider" | "job" | "audit" | "trace" | "metric";

function normalizedKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCredentialKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return [...CREDENTIAL_KEYS].some(
    (candidate) =>
      normalized === candidate ||
      (normalized.endsWith(candidate) && normalized.length > candidate.length),
  );
}

function isSensitiveTextKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return [...SENSITIVE_TEXT_KEYS].some(
    (candidate) =>
      normalized === candidate ||
      normalized.startsWith(candidate) ||
      normalized.endsWith(candidate),
  );
}

function isOperationalStringKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return (
    OPERATIONAL_STRING_KEYS.has(normalized) ||
    (normalized.endsWith("id") &&
      !["driverlicense", "taxid", "socialsecurityid"].includes(normalized)) ||
    normalized.endsWith("timestamp") ||
    (normalized.endsWith("at") && normalized.length > 2)
  );
}

function isOperationalNumberKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return (
    OPERATIONAL_NUMBER_KEYS.has(normalized) ||
    normalized.endsWith("count") ||
    normalized.endsWith("durationms") ||
    normalized.endsWith("generation")
  );
}

function isOperationalBooleanKey(key: string): boolean {
  return OPERATIONAL_BOOLEAN_KEYS.has(normalizedKey(key));
}

function isHeaderContainer(key: string): boolean {
  const normalized = normalizedKey(key);
  return normalized === "headers" || normalized.endsWith("headers");
}

function bounded(value: string): string {
  return value.length > MAX_STRING_LENGTH
    ? `${value.slice(0, MAX_STRING_LENGTH)}…[TRUNCATED]`
    : value;
}

function sanitizeUrl(value: string): string {
  try {
    const parsed = new URL(value);
    if (parsed.username || parsed.password) {
      parsed.username = "";
      parsed.password = "";
    }
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(normalizedKey(key))) {
        parsed.searchParams.set(key, "[REDACTED]");
      }
    }
    return parsed.toString();
  } catch {
    return value;
  }
}

function sanitizeEmbeddedUrls(value: string): string {
  return value.replace(/\bhttps?:\/\/[^\s<>"']+/gi, (candidate) =>
    sanitizeUrl(candidate),
  );
}

function sanitizeString(
  value: string,
  depth: number,
  context: PersistenceContext = "general",
): string {
  const limited = bounded(value);
  const trimmed = limited.trim();
  if (
    depth < MAX_DEPTH &&
    trimmed.length <= MAX_SERIALIZED_JSON_LENGTH &&
    ((trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]")))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(
        sanitizePersistenceNode(parsed, context, "", depth + 1, new Set()),
      );
    } catch {
      // Preserve non-JSON operational text after applying string redaction.
    }
  }
  return sanitizeTranscript(sanitizeEmbeddedUrls(sanitizeUrl(limited)))
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(
      /\b((?:api[_-]?key|access[_-]?token|auth(?:orization)?[_-]?token|secret|password|session|signature|code)\s*[:=]\s*)[^\s,;&]+/gi,
      "$1[REDACTED]",
    )
    .replace(
      /((?:^|;\s*)(?:cookie|session(?:id)?|auth(?:orization)?)\s*=\s*)[^;]+/gi,
      "$1[REDACTED]",
    )
    .replace(
      /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^@\s/]+)@/gi,
      "$1[REDACTED]:[REDACTED]@",
    );
}

export function sanitizePersistedHeaders(
  headers: Record<string, unknown>,
): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(headers).slice(
    0,
    MAX_ENTRIES,
  )) {
    const name = rawName.trim().toLowerCase();
    if (!SAFE_HEADERS.has(name) || isCredentialKey(name)) continue;
    safe[name] = sanitizeString(String(rawValue).trim(), 0).slice(0, 1000);
  }
  return safe;
}

function sanitizePersistenceNode(
  value: unknown,
  context: PersistenceContext,
  key = "",
  depth = 0,
  ancestors: Set<object> = new Set(),
): unknown {
  try {
    if (isCredentialKey(key)) return "[REDACTED]";
    if (isSensitiveTextKey(key)) {
      if (typeof value === "string") return "[REDACTED_SENSITIVE_TEXT]";
      if (typeof value === "number" || typeof value === "bigint") {
        return "[REDACTED_NUMERIC_VALUE]";
      }
      if (typeof value === "boolean") return "[REDACTED_BOOLEAN_VALUE]";
      return "[REDACTED_SENSITIVE_VALUE]";
    }
    if (typeof value === "string") {
      if (context !== "general" && !isOperationalStringKey(key)) {
        return "[REDACTED_SENSITIVE_TEXT]";
      }
      return sanitizeString(value, depth, context);
    }
    if (value === null) {
      return value;
    }
    if (typeof value === "number") {
      return context === "general" || isOperationalNumberKey(key)
        ? value
        : "[REDACTED_NUMERIC_VALUE]";
    }
    if (typeof value === "boolean") {
      return context === "general" || isOperationalBooleanKey(key)
        ? value
        : "[REDACTED_BOOLEAN_VALUE]";
    }
    if (typeof value === "bigint") return "[REDACTED_NUMERIC_VALUE]";
    if (value === undefined) return null;
    if (depth >= MAX_DEPTH) return "[MAX_DEPTH]";
    if (typeof value !== "object") return sanitizeString(String(value), depth);
    if (ancestors.has(value)) return "[CIRCULAR]";

    const nextAncestors = new Set(ancestors);
    nextAncestors.add(value);
    if (isHeaderContainer(key)) {
      if (Array.isArray(value)) return [];
      return sanitizePersistedHeaders(value as Record<string, unknown>);
    }
    if (value instanceof Error) {
      return sanitizePersistenceValue(
        {
          errorClass: value.name,
          message: "[REDACTED_ERROR_MESSAGE]",
          cause: value.cause,
          ...Object.fromEntries(
            Object.entries(value).filter(
              ([childKey]) => !["message", "stack", "cause"].includes(childKey),
            ),
          ),
        },
        { context },
      );
    }
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_ENTRIES)
        .map((item) =>
          sanitizePersistenceNode(item, context, key, depth + 1, nextAncestors),
        );
    }
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, MAX_ENTRIES)
        .map(([childKey, childValue]) => [
          childKey,
          sanitizePersistenceNode(
            childValue,
            context,
            childKey,
            depth + 1,
            nextAncestors,
          ),
        ]),
    );
  } catch {
    return "[SANITIZATION_FAILED]";
  }
}

export function sanitizePersistenceValue(
  value: unknown,
  options: {
    context?: PersistenceContext;
    rootValueKind?: "operational-id";
  } = {},
): unknown {
  return sanitizePersistenceNode(
    value,
    options.context ?? "general",
    options.rootValueKind === "operational-id" ? "id" : "",
    0,
    new Set(),
  );
}

function stableFingerprint(value: unknown): string {
  const seen = new WeakSet<object>();
  const serialized = JSON.stringify(value, (_key, child) => {
    if (child && typeof child === "object") {
      if (seen.has(child)) return "[CIRCULAR]";
      seen.add(child);
      if (!Array.isArray(child)) {
        return Object.fromEntries(
          Object.entries(child as Record<string, unknown>).sort(
            ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0),
          ),
        );
      }
    }
    return child;
  });
  return createHash("sha256")
    .update(serialized ?? "undefined")
    .digest("hex");
}

export function sanitizeBusinessAuditMetadata(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return sanitizePersistenceValue(value, { context: "audit" });
  }
  const source = value as Record<string, unknown>;
  const hasBeforeAfter = "before" in source || "after" in source;
  if (!hasBeforeAfter) {
    return sanitizePersistenceValue(source, { context: "audit" });
  }
  const before =
    source.before && typeof source.before === "object"
      ? (source.before as Record<string, unknown>)
      : {};
  const after =
    source.after && typeof source.after === "object"
      ? (source.after as Record<string, unknown>)
      : {};
  const changedFields = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ]
    .filter(
      (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
    )
    .sort();
  const remaining = Object.fromEntries(
    Object.entries(source).filter(
      ([key]) => !["before", "after"].includes(key),
    ),
  );
  return {
    ...(sanitizePersistenceValue(remaining, { context: "audit" }) as object),
    changedFields,
    beforeFingerprint: stableFingerprint(before),
    afterFingerprint: stableFingerprint(after),
  };
}

export type PersistenceSafeFailure = Readonly<{
  machineCode: string;
  summary: string;
  retryable: boolean;
  errorClass: string;
  providerStatus?: string;
  diagnosticFingerprint: string;
}>;

function safeMachineCode(value: unknown): string {
  const normalized = String(value ?? "OPERATION_FAILED")
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_")
    .slice(0, 100);
  return normalized || "OPERATION_FAILED";
}

export function serializePersistenceSafeFailure(
  failure:
    | unknown
    | {
        code?: unknown;
        message?: unknown;
        retryable?: boolean;
        status?: unknown;
      },
): PersistenceSafeFailure {
  try {
    const ficos = failure instanceof FicosError ? failure : undefined;
    const record =
      failure && typeof failure === "object"
        ? (failure as Record<string, unknown>)
        : {};
    const machineCode = safeMachineCode(
      ficos?.machineCode ?? record.code ?? "OPERATION_FAILED",
    );
    const retryable =
      ficos?.recoverability === "RETRYABLE" ||
      (!ficos && record.retryable === true);
    const errorClass =
      failure instanceof Error
        ? failure.name.slice(0, 100)
        : "OperationalFailure";
    const providerStatus =
      typeof record.status === "number" ||
      (typeof record.status === "string" &&
        /^[A-Z0-9_-]{1,40}$/i.test(record.status))
        ? String(record.status)
        : undefined;
    const fingerprintBasis = JSON.stringify(
      sanitizePersistenceValue(
        {
          machineCode,
          errorClass,
          providerStatus,
          details: ficos?.details,
          failure,
        },
        { context: "provider" },
      ),
    ).slice(0, 20_000);
    return Object.freeze({
      machineCode,
      summary: retryable
        ? "A retryable operation failure was recorded."
        : "An operation failure was recorded.",
      retryable,
      errorClass,
      ...(providerStatus ? { providerStatus } : {}),
      diagnosticFingerprint: createHash("sha256")
        .update(fingerprintBasis)
        .digest("hex"),
    });
  } catch {
    return Object.freeze({
      machineCode: "SANITIZED_OPERATION_FAILURE",
      summary: "An operation failure was recorded.",
      retryable: false,
      errorClass: "UnknownError",
      diagnosticFingerprint: createHash("sha256")
        .update("sanitization-failed")
        .digest("hex"),
    });
  }
}

export const PERSISTENCE_SANITIZER_LIMITS = Object.freeze({
  maxDepth: MAX_DEPTH,
  maxEntries: MAX_ENTRIES,
  maxStringLength: MAX_STRING_LENGTH,
});
