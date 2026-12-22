// F-A12 (specs/AFFILIATE_SPEC.md): a store user without `affiliates:write` (staff, cs, gudang) may
// work the affiliate list but must not receive an affiliate's phone, email or bank account. Masking
// happens HERE, on the server, before the row reaches the client — hiding it in the UI would still
// ship the digits in the RSC payload.

/** Keep the last 4 characters: `081283098098` → `••••8098`. Short values are masked whole. */
export function maskTail(value: string, keep = 4): string {
  const v = value.replace(/\s+/g, "");
  return v.length > keep ? `••••${v.slice(-keep)}` : "••••";
}

/** `sari@gmail.com` → `s•••@gmail.com`. */
export function maskEmail(value: string): string {
  const at = value.indexOf("@");
  return at > 0 ? `${value[0]}•••${value.slice(at)}` : "••••";
}

export type AffiliateContact = {
  /** Null = the Seller erased this person's data (F-A17). */
  phone: string | null;
  email: string | null;
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
};

/** The phone / email / bank line the Seller panel may show for this viewer. */
export function affiliateContactView(a: AffiliateContact, full: boolean) {
  const bankName = a.bankName?.trim() || null;
  const rawAccount = a.bankAccount?.trim() || null;
  const account = rawAccount && (full ? rawAccount : maskTail(rawAccount));
  const holder = a.bankHolder?.trim() || null;
  const bankParts = [bankName, account, holder && `a.n. ${holder}`].filter(Boolean);
  return {
    phone: a.phone && (full ? a.phone : maskTail(a.phone)),
    email: a.email && (full ? a.email : maskEmail(a.email)),
    bank: bankParts.length ? bankParts.join(" · ") : null,
    contactMasked: !full,
  };
}
