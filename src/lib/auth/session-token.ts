import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_MESSAGE = "ficos-voice-development-session-v1";

export function createDevelopmentSessionToken(secret: string): string {
  return createHmac("sha256", secret).update(TOKEN_MESSAGE).digest("hex");
}

export function matchesSecret(value: string, expected: string): boolean {
  const valueBuffer = Buffer.from(value);
  const expectedBuffer = Buffer.from(expected);

  return (
    valueBuffer.length === expectedBuffer.length &&
    timingSafeEqual(valueBuffer, expectedBuffer)
  );
}
