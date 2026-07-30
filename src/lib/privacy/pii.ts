export type DataSensitivity =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "CUSTOMER_PERSONAL_INFORMATION"
  | "SENSITIVE_INSURANCE_INFORMATION"
  | "AUTHENTICATION_SECRET"
  | "PROVIDER_CREDENTIAL"
  | "CALL_AUDIO"
  | "TRANSCRIPT"
  | "AUDIT_RECORD";

const PII_KEY =
  /(email|phone|address|firstName|lastName|name|ssn|dob|license|transcript)/i;

export function maskEmail(value: string): string {
  const [local = "", domain = ""] = value.split("@");
  if (!domain) return "[MASKED_EMAIL]";
  return `${local.slice(0, 1)}***@${domain}`;
}

export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 4 ? `***-***-${digits.slice(-4)}` : "[MASKED_PHONE]";
}

export function sanitizeTranscript(value: string): string {
  return value
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL]")
    .replace(
      /\b(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
      "[PHONE]",
    )
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[SSN]");
}

export function redactPii(value: unknown, key = ""): unknown {
  if (PII_KEY.test(key)) return "[REDACTED_PII]";
  if (Array.isArray(value)) return value.map((item) => redactPii(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redactPii(childValue, childKey),
      ]),
    );
  }
  return value;
}
