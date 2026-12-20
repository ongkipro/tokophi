import { describe, expect, it } from "vitest";
import { normalizeGtmId } from "./gtm";

describe("normalizeGtmId", () => {
  it("folds case and trims a real container id", () => {
    expect(normalizeGtmId("  gtm-abc1234 ")).toBe("GTM-ABC1234");
  });
  it("blank means clear", () => {
    expect(normalizeGtmId("   ")).toBe("");
  });
  it("refuses anything that could leave the script it is written into", () => {
    for (const bad of ["GTM-ABC'1", "GTM-AB/CD", "GTM-ABC D", "AW-123456789", "G-ABC1234", "GTM-", "GTM-ABC1234\"><script>"]) {
      expect(normalizeGtmId(bad), bad).toBeNull();
    }
  });
});
