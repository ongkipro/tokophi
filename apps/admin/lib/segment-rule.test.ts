import { describe, expect, it } from "vitest";
import { describeRule, parseSegmentRule, segmentRuleError } from "./segment-rule";

describe("segment rule (G-20)", () => {
  it("keeps only known, valid fields; nothing left = no rule", () => {
    expect(parseSegmentRule({ minOrders: 2, minSpent: -1, idleDays: 1.5, activeDays: "30", city: "  Bandung ", evil: 1 })).toEqual({ minOrders: 2, city: "Bandung" });
    expect(parseSegmentRule({ maxOrders: 0 })).toEqual({ maxOrders: 0 });
    for (const v of [null, "x", {}, { minOrders: 0 }, { city: " " }, { minOrders: Number.NaN }]) expect(parseSegmentRule(v)).toBeNull();
  });
  it("names a rule that can match nobody", () => {
    expect(segmentRuleError({ minOrders: 3, maxOrders: 2 })).toMatch(/minimal lebih besar/);
    expect(segmentRuleError({ activeDays: 30, idleDays: 30 })).toMatch(/lebih kecil/);
    expect(segmentRuleError({ maxOrders: 0, idleDays: 5 })).toMatch(/tanpa pesanan/);
    expect(segmentRuleError({ activeDays: 90, idleDays: 30, minOrders: 1, maxOrders: 1 })).toBeNull();
  });
  it("says the rule in words", () => {
    expect(describeRule({ maxOrders: 0 })).toEqual(["Belum pernah pesan"]);
    expect(describeRule({ minOrders: 2, maxOrders: 5, idleDays: 60, city: "Solo" })).toEqual(["2–5 pesanan", "Tidak belanja 60 hari atau lebih", "Kota: Solo"]);
  });
});
