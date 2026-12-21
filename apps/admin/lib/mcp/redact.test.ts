import { describe, expect, it } from "vitest";
import { UNTRUSTED_MAX, firstName, maskMail, maskPhone, untrusted } from "./redact";

describe("untrusted()", () => {
  it("labels the text with its source", () => {
    expect(untrusted("order_note", "kirim sore ya")).toEqual({ untrusted: { source: "order_note", text: "kirim sore ya" } });
  });

  it("strips control, bidi and zero-width characters and collapses whitespace", () => {
    const raw = "a\u0000b\u0007c\u202Ed\u2066e\u200Bf\uFEFFg\u009Bh  \n\t i";
    expect(untrusted("s", raw)?.untrusted.text).toBe("abcdefgh i");
  });

  it("also the Arabic letter mark, the soft hyphen and the invisible TAG block; CR is a space", () => {
    expect(untrusted("s", "Jl.\u061C Ma\u00ADwar\u{E0049}\u{E0047}\u{E004E}\rRT 03")?.untrusted.text).toBe("Jl. Mawar RT 03");
  });

  it("caps at UNTRUSTED_MAX characters with an ellipsis, never splitting a surrogate pair", () => {
    const t = untrusted("s", "😀".repeat(UNTRUSTED_MAX + 10))!.untrusted.text;
    expect(Array.from(t)).toHaveLength(UNTRUSTED_MAX);
    expect(t.endsWith("…")).toBe(true);
    expect(t).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(untrusted("s", "x".repeat(UNTRUSTED_MAX))!.untrusted.text).toHaveLength(UNTRUSTED_MAX);
  });

  it("empty or only-invisible text is null", () => {
    expect(untrusted("s", null)).toBeNull();
    expect(untrusted("s", "  \u202E\u200B ")).toBeNull();
  });
});

describe("person fields", () => {
  it("first name only; masked phone and email", () => {
    expect(firstName("  Sari Wulandari Putri ")).toBe("Sari");
    expect(firstName("\u200E\uFEFF Sari Wulandari")).toBe("Sari"); // pasted from a contact card
    expect(firstName("")).toBeNull();
    expect(maskPhone("6281234567890")).toBe("••••7890");
    expect(maskMail("sari.w@example.test")).toBe("s•••@example.test");
    expect(maskPhone(null)).toBeNull();
  });
});
