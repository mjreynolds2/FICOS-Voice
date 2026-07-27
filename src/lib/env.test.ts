import { describe, expect, it } from "vitest";
import { validateServerEnv } from "./env";

describe("server environment validation", () => {
  it("parses a complete local environment", () => {
    expect(
      validateServerEnv({
        DATABASE_URL: "file:./prisma/test.db",
        ENABLE_DEV_ACCESS_GATE: "true",
        DEV_ACCESS_CODE: "local-code",
        DEV_SESSION_SECRET: "12345678901234567890123456789012",
        DEV_USER_EMAIL: "dev.owner@ficos.example",
      }),
    ).toMatchObject({
      DATABASE_URL: "file:./prisma/test.db",
      ENABLE_DEV_ACCESS_GATE: true,
    });
  });

  it("rejects a short session secret", () => {
    expect(() =>
      validateServerEnv({
        DATABASE_URL: "file:./prisma/test.db",
        ENABLE_DEV_ACCESS_GATE: "true",
        DEV_ACCESS_CODE: "local-code",
        DEV_SESSION_SECRET: "too-short",
        DEV_USER_EMAIL: "dev.owner@ficos.example",
      }),
    ).toThrow();
  });
});
