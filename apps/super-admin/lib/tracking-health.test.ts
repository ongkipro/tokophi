import { describe, expect, it } from "vitest";
import { sortTrackingHealth, trackingVerdict, type TrackingHealthRow } from "./tracking-health";

const row = (over: Partial<TrackingHealthRow>): TrackingHealthRow => ({
  storeId: "s", storeName: "Toko", channel: "meta", browser: true, server: true,
  succeeded: 0, queued: 0, held: 0, failed: 0, deadLetter: 0, lastDeliveredAt: null, lastErrorCode: null, ...over,
});

describe("trackingVerdict", () => {
  it("puts a delivery that will never be retried above any number of successes", () => {
    expect(trackingVerdict(row({ succeeded: 500, deadLetter: 1 }))).toBe("attention");
  });
  it("reads a failed row that is still being retried as retrying, not as a fault", () => {
    expect(trackingVerdict(row({ succeeded: 3, failed: 2 }))).toBe("retrying");
  });
  it("is healthy only when something was sent or is due", () => {
    expect(trackingVerdict(row({ succeeded: 1 }))).toBe("healthy");
    expect(trackingVerdict(row({ queued: 4 }))).toBe("healthy");
  });
  it("never calls an unmeasured channel healthy", () => {
    expect(trackingVerdict(row({}))).toBe("idle");
    expect(trackingVerdict(row({ held: 9 }))).toBe("idle");
    expect(trackingVerdict(row({ server: false }))).toBe("browser_only");
  });
});

describe("sortTrackingHealth", () => {
  it("lists problems first, then by store name", () => {
    const rows = [
      row({ storeName: "Zeta", succeeded: 1 }),
      row({ storeName: "Beta", server: false }),
      row({ storeName: "Mira", failed: 1 }),
      row({ storeName: "Alfa", succeeded: 1 }),
      row({ storeName: "Kana", deadLetter: 2 }),
      row({ storeName: "Dewi" }),
    ];
    expect(sortTrackingHealth(rows).map((r) => r.storeName)).toEqual(["Kana", "Mira", "Dewi", "Alfa", "Zeta", "Beta"]);
  });
});
