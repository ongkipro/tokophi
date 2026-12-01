import { describe, expect, it } from "vitest";
import { bankTransferNotice } from "./bank-readiness";

describe("bankTransferNotice (SOM-1c)", () => {
  it("returns the notice when viewer can edit settings and bank account is incomplete", () => {
    expect(bankTransferNotice({ canWriteSettings: true, bankComplete: false })).toEqual({
      title: "Isi rekening untuk menerima transfer",
      body: "Lengkapi rekening bank toko agar pembeli bisa membayar lewat Transfer Bank langsung ke rekening Anda.",
      href: "/pengaturan?section=rekening",
      cta: "Isi rekening",
    });
  });

  it("returns null once the bank account is complete", () => {
    expect(bankTransferNotice({ canWriteSettings: true, bankComplete: true })).toBeNull();
  });

  it("returns null for non-owners who cannot fix settings", () => {
    expect(bankTransferNotice({ canWriteSettings: false, bankComplete: false })).toBeNull();
  });
});
