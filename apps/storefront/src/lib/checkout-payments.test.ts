import { describe, expect, it } from "vitest";
import { buildCheckoutPayGroups } from "./checkout-payments";

describe("buildCheckoutPayGroups (SOM-1c)", () => {
  const gateway = [
    { code: "QRIS", label: "QRIS", kind: "qris" },
    { code: "VABCA", label: "Virtual Account BCA", kind: "va" },
    { code: "VABNI", label: "Virtual Account BNI", kind: "va" },
  ];

  it("places manual bank transfer first with Rp0 fee when enabled", () => {
    const groups = buildCheckoutPayGroups(gateway, { enabled: true, bankName: "BCA" });
    expect(groups.map((g) => g.kind)).toEqual(["transfer", "qris", "va"]);
    expect(groups[0]).toMatchObject({
      kind: "transfer",
      title: "Transfer bank",
      hint: "Transfer langsung ke rekening BCA penjual (tanpa biaya admin)",
    });
    expect(groups[0]!.items).toHaveLength(1);
    expect(groups[0]!.items[0]).toMatchObject({
      id: "transfer",
      label: "Transfer Bank",
      feeType: "flat",
      feeValue: 0,
    });
  });

  it("omits manual bank transfer when disabled or incomplete", () => {
    const groups = buildCheckoutPayGroups(gateway, { enabled: false, bankName: null });
    expect(groups.map((g) => g.kind)).toEqual(["qris", "va"]);
    expect(groups[1]!.items.map((i) => i.short)).toEqual(["BCA", "BNI"]);
  });

  it("returns transfer alone when no gateway channels exist", () => {
    const groups = buildCheckoutPayGroups([], { enabled: true, bankName: "Mandiri" });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.items[0]!.id).toBe("transfer");
  });

  it("returns empty array when neither transfer nor gateway channels exist", () => {
    expect(buildCheckoutPayGroups([], { enabled: false, bankName: null })).toEqual([]);
  });

  it("preserves explicit Rp0 fee from per-store payment plugins (SOM-4)", () => {
    const pluginChannels = [
      { code: "QRIS", label: "QRIS", kind: "qris", feeType: "flat" as const, feeValue: 0, feeBase: "payable" as const },
      { code: "VABCA", label: "Virtual Account BCA", kind: "va", feeType: "flat" as const, feeValue: 0, feeBase: "payable" as const },
    ];
    const groups = buildCheckoutPayGroups(pluginChannels, { enabled: true, bankName: "BCA" });
    const qris = groups.find((g) => g.kind === "qris")!.items[0]!;
    const vabca = groups.find((g) => g.kind === "va")!.items[0]!;
    expect(qris).toMatchObject({ id: "QRIS", feeType: "flat", feeValue: 0 });
    expect(vabca).toMatchObject({ id: "VABCA", feeType: "flat", feeValue: 0 });
  });
});
