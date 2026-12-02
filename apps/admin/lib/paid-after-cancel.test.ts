import { describe, expect, it } from "vitest";
import { paidAfterCancel } from "./paid-after-cancel";

const paidQris = { status: "berhasil", method: "qris", provider: "autolaris" };

describe("paidAfterCancel", () => {
  it("warns when a plugin payment settled on a cancelled order", () => {
    const r = paidAfterCancel({ orderStatus: "batal", payment: paidQris, hasRefundRecord: false });
    expect(r?.title).toMatch(/dibatalkan/);
    expect(r?.body).toMatch(/payment gateway/);
  });

  it("warns on a returned order too, with its own title", () => {
    const r = paidAfterCancel({ orderStatus: "retur", payment: paidQris, hasRefundRecord: false });
    expect(r?.title).toMatch(/diretur/);
  });

  it("points a paid bank transfer at the store's bank account", () => {
    const r = paidAfterCancel({
      orderStatus: "batal",
      payment: { status: "berhasil", method: "transfer", provider: "manual" },
      hasRefundRecord: false,
    });
    expect(r?.body).toMatch(/rekening bank/);
  });

  it("stays silent on a live or completed order", () => {
    for (const orderStatus of ["baru", "diproses", "dikirim", "selesai"]) {
      expect(paidAfterCancel({ orderStatus, payment: paidQris, hasRefundRecord: false })).toBeNull();
    }
  });

  it("stays silent when the cancelled order was never paid", () => {
    for (const status of ["menunggu", "gagal"]) {
      expect(
        paidAfterCancel({ orderStatus: "batal", payment: { ...paidQris, status }, hasRefundRecord: false }),
      ).toBeNull();
    }
    expect(paidAfterCancel({ orderStatus: "batal", payment: null, hasRefundRecord: false })).toBeNull();
  });

  it("never warns on COD", () => {
    expect(
      paidAfterCancel({
        orderStatus: "batal",
        payment: { status: "berhasil", method: "cod", provider: "cod" },
        hasRefundRecord: false,
      }),
    ).toBeNull();
  });

  it("defers to an existing refund record (pre-SOM-6a history has its own block)", () => {
    expect(paidAfterCancel({ orderStatus: "batal", payment: paidQris, hasRefundRecord: true })).toBeNull();
  });
});
