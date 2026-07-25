import { describe, expect, it } from "vitest";
import { createDevelopmentSessionToken, matchesSecret } from "./session-token";

describe("development session tokens", () => {
  it("creates deterministic tokens without exposing the secret", () => {
    const token = createDevelopmentSessionToken(
      "12345678901234567890123456789012",
    );

    expect(token).toHaveLength(64);
    expect(token).not.toContain("12345678901234567890123456789012");
  });

  it("compares equal-length secrets safely", () => {
    expect(matchesSecret("same-value", "same-value")).toBe(true);
    expect(matchesSecret("wrong-value", "same-value")).toBe(false);
    expect(matchesSecret("short", "same-value")).toBe(false);
  });
});
