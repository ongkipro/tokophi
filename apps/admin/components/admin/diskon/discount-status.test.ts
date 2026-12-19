import { describe, expect, it } from "vitest";
import { STATUS_TONES } from "@tokophi/ui/admin/status-tones";
import { DISCOUNT_STATUS_META, DISCOUNT_STATUS_ORDER, FLASH_STATE_META, FLASH_STATE_ORDER, flashState } from "./discount-status";

// The flash-sale state is decided on the server (`isLive` / `isUpcoming`, same clock as the price);
// this only orders the flags. `nonaktif` wins over "upcoming" but never over "live", the precedence
// the list badge has always had (a live sale is discounting right now, whatever its row says).
describe("flashState", () => {
  it("live beats everything", () => {
    expect(flashState({ isLive: true, isUpcoming: false, status: "aktif" })).toBe("berlangsung");
  });
  it("nonaktif is OFF even when its window is still ahead", () => {
    expect(flashState({ isLive: false, isUpcoming: true, status: "nonaktif" })).toBe("nonaktif");
  });
  it("upcoming when the window has not opened", () => {
    expect(flashState({ isLive: false, isUpcoming: true, status: "terjadwal" })).toBe("terjadwal");
  });
  it("ended otherwise", () => {
    expect(flashState({ isLive: false, isUpcoming: false, status: "aktif" })).toBe("berakhir");
  });
});

describe("discount and flash state vocabulary", () => {
  it("every derived voucher state has a tab and a group, in one order", () => {
    expect([...DISCOUNT_STATUS_ORDER].sort()).toEqual(Object.keys(DISCOUNT_STATUS_META).sort());
    expect([...FLASH_STATE_ORDER].sort()).toEqual(Object.keys(FLASH_STATE_META).sort());
  });
  it("uses only shared tones (each carries a glyph)", () => {
    for (const m of [...Object.values(DISCOUNT_STATUS_META), ...Object.values(FLASH_STATE_META)]) {
      expect(STATUS_TONES[m.tone]).toBeDefined();
      expect(m.icon).toBeTruthy();
    }
  });
});
