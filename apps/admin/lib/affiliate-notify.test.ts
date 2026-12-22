import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@tokophi/db", () => ({ db: {}, schema: {} }));
import { noticeEmail } from "./affiliate-notify";

const f = { to: "rina@demo.local", name: "Rina", store: "Batik <Nusantara>", code: "RINA10" };

describe("affiliate notice emails", () => {
  it("nobody to send to ⇒ no email", () => {
    expect(noticeEmail("approved", { ...f, to: null }, null)).toBeNull();
  });
  it("approved names the store and the code; links to the app when it is open", () => {
    const m = noticeEmail("approved", f, "https://affiliate.tokophi.com")!;
    expect(m.subject).toContain("disetujui");
    expect(m.text).toContain("RINA10");
    expect(m.text).toContain("https://affiliate.tokophi.com");
    expect(m.html).not.toContain("<Nusantara>");
  });
  it("rejected does not promise anything", () => {
    const m = noticeEmail("rejected", f, null)!;
    expect(m.subject).toContain("belum disetujui");
    expect(m.text).not.toContain("http");
  });
  it("paid states the amount in IDR, the order and the seller's note", () => {
    const m = noticeEmail("paid", { ...f, amount: 25000, order: "PHI-1001", note: "BCA ref 77" }, null)!;
    expect(m.subject).toMatch(/Rp\s?25\.000/);
    expect(m.text).toContain("PHI-1001");
    expect(m.text).toContain("BCA ref 77");
  });
  it("paidBatch summarises multiple commissions in one email with total IDR and note", () => {
    const m = noticeEmail("paidBatch", { ...f, amount: 75000, count: 3, note: "Batch ref 88" }, "https://affiliate.tokophi.com")!;
    expect(m.subject).toMatch(/Rp\s?75\.000/);
    expect(m.subject).toContain("3 pesanan");
    expect(m.text).toContain("3 komisi");
    expect(m.text).toContain("Batch ref 88");
  });
});
