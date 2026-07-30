import { randomBytes, randomUUID } from "node:crypto";

export function secureId(prefix?: string): string {
  const id = randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function secureToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < 16 || bytes > 128) {
    throw new RangeError(
      "Secure token size must be an integer from 16 through 128 bytes.",
    );
  }
  return randomBytes(bytes).toString("base64url");
}
