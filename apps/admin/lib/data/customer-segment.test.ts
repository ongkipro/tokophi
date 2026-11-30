import { describe, expect, it } from "vitest";
import { segmentFor } from "./customers";

// UI-REVIEW-1116 O-03. The segment used to be a stored column only the seed wrote, so a customer with
// real orders read "Baru" forever. It is now derived from the live order figures by this rule — the
// rule the seed applied — so the Pelanggan tabs and "Pelanggan VIP" count real buyers.
describe("segmentFor", () => {
  it("VIP is decided by spend, before order count", () => {
    expect(segmentFor(1, 6_000_001)).toBe("vip");
    expect(segmentFor(40, 6_000_001)).toBe("vip");
  });
  it("boundaries are strict (> not >=), matching the seed", () => {
    expect(segmentFor(13, 6_000_000)).toBe("loyal");
    expect(segmentFor(12, 0)).toBe("reguler");
    expect(segmentFor(4, 0)).toBe("reguler");
    expect(segmentFor(3, 0)).toBe("baru");
    expect(segmentFor(0, 0)).toBe("baru");
  });
});
