import { describe, expect, it } from "vitest";
import { validateServerEnv } from "./env";

describe("server environment validation", () => {
  it("parses a complete local environment", () => {
    expect(
      validateServerEnv({
        APP_ENV: "test",
        DATABASE_URL: "file:./prisma/test.db",
        ENABLE_DEV_ACCESS_GATE: "true",
        DEV_ACCESS_CODE: "local-code",
        DEV_SESSION_SECRET: "12345678901234567890123456789012",
        DEV_USER_EMAIL: "dev.owner@ficos.example",
        WEBHOOK_VERIFIER_ID: "ficos.crm.hmac-sha256",
        WEBHOOK_VERIFIER_CONFIG_VERSION: "1",
      }),
    ).toMatchObject({
      DATABASE_URL: "file:./prisma/test.db",
      ENABLE_DEV_ACCESS_GATE: true,
    });
  });

  it("rejects a short session secret", () => {
    expect(() =>
      validateServerEnv({
        APP_ENV: "test",
        DATABASE_URL: "file:./prisma/test.db",
        ENABLE_DEV_ACCESS_GATE: "true",
        DEV_ACCESS_CODE: "local-code",
        DEV_SESSION_SECRET: "too-short",
        DEV_USER_EMAIL: "dev.owner@ficos.example",
        WEBHOOK_VERIFIER_ID: "ficos.crm.hmac-sha256",
        WEBHOOK_VERIFIER_CONFIG_VERSION: "1",
      }),
    ).toThrow();
  });
});
