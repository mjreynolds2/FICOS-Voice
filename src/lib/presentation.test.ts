import { describe, expect, it } from "vitest";
import { initials, titleCaseEnum } from "./presentation";

describe("presentation helpers", () => {
  it("converts enum values to readable labels", () => {
    expect(titleCaseEnum("APPOINTMENT_SET")).toBe("Appointment Set");
    expect(titleCaseEnum("NEW")).toBe("New");
  });

  it("builds lead initials", () => {
    expect(initials("Jennifer", "Martinez")).toBe("JM");
  });
});
