import type { ZodType } from "zod";
import { ValidationError } from "@/lib/commands/errors";

export function assertPayloadSize(
  payload: string | Uint8Array,
  maximumBytes: number,
): void {
  const bytes =
    typeof payload === "string"
      ? Buffer.byteLength(payload, "utf8")
      : payload.byteLength;
  if (bytes > maximumBytes) {
    throw new ValidationError(
      "Request payload exceeds the configured size limit.",
      {
        bytes,
        maximumBytes,
      },
    );
  }
}

export function normalizeText(value: string, maximumLength = 10_000): string {
  const normalized = value
    .normalize("NFKC")
    .replace(/\u0000/g, "")
    .trim();
  if (normalized.length > maximumLength) {
    throw new ValidationError("Text exceeds the configured character limit.", {
      length: normalized.length,
      maximumLength,
    });
  }
  return normalized;
}

export function validateRequest<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError("Request schema validation failed.", {
      issues: result.error.issues.map(({ path, message }) => ({
        path: path.join("."),
        message,
      })),
    });
  }
  return result.data;
}
