import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// THE OWNER'S AGREEMENT IS SHOWN WHERE THE ACCOUNT IS CREATED (Mengantar Partner docs: "Get their agreement to
// the Mengantar Terms and Conditions and Privacy Policy … it has to happen on your side").
// Server side, `connectStoreMengantar` refuses to register without recorded consent
// (mengantar-account.test.ts "no owner consent …"); consent is recorded only by signup and by the Pengaturan
// click. This file pins the other half: those two screens actually SHOW the sentence. `codeOnly` — a
// commented-out <MengantarConsent> must not keep this green.
const read = (p: string) => codeOnly(readFileSync(new URL(p, import.meta.url), "utf8"));
const SIGNUP = read("../app/daftar/daftar-form.tsx");
const CARD = read("../components/admin/pengaturan/mengantar-card.tsx");
const ACTIONS = read("./actions/mengantar.ts");
const REGISTER = read("./actions/register.ts");
const PROVISION = read("./provision.ts");
const CONSENT = readFileSync(new URL("../components/admin/mengantar-consent.tsx", import.meta.url), "utf8");

// ── Signup (SOM-7a / ADR 0023) ───────────────────────────────────────────────────────────────────
// Every self-serve store registers its own NEW Mengantar account through the Partner API, so the
// Mengantar agreement renders UNCONDITIONALLY after `</form>` on `/daftar` (visible on every step,
// including Google signup on step ①). Each predicate is a function so the mutation test below proves
// it red on a mutated copy. `codeOnly` re-joins tokens with single spaces (`/ >`, `</ form >`).

function sentenceUnconditionalAfterForm(src: string): boolean {
  const formEnd = src.search(/<\/\s*form\s*>/);
  const at = src.search(/<\s*MengantarConsent\s+action\s*=\s*"signup"\s*\/\s*>/);
  if (formEnd < 0 || at < formEnd) return false;
  // Unconditional: immediately preceded by `</form>` (stripping empty `{ }` JSX comment placeholders left by codeOnly).
  const between = src.slice(formEnd, at).replace(/\{\s*\}/g, "").trim();
  return /^<\/\s*form\s*>$/.test(between);
}

const formPostsConsent = (src: string) => /name\s*=\s*"mengantarConsent"\s+value\s*=\s*"1"/.test(src);
const googlePassesConsent = (src: string) => /<\s*GoogleButton[\s\S]*?mengantarConsent\b/.test(src);

function impersonationBlockedBeforeConnect(src: string, fnName: string): boolean {
  const start = src.indexOf(`export async function ${fnName}`);
  if (start < 0) return false;
  const rest = src.slice(start);
  const nextExport = rest.indexOf("export async function", 20);
  const body = nextExport < 0 ? rest : rest.slice(0, nextExport);
  const imp = body.search(/if\s*\(\s*session\s*\.\s*imp\s*\)\s*return\s*\{\s*ok\s*:\s*false/);
  if (imp < 0) return false;
  const reqAt = body.search(/requeueMengantar\s*\(/);
  const connAt = body.search(/connectStoreMengantar\s*\(/);
  return reqAt > imp && connAt > imp;
}

describe("Mengantar consent is shown where the account is created (SOM-7a)", () => {
  it("signup: the sentence renders unconditionally after </form> on every step, posting mengantarConsent=1 and passing it to GoogleButton", () => {
    expect(sentenceUnconditionalAfterForm(SIGNUP)).toBe(true);
    expect(formPostsConsent(SIGNUP)).toBe(true);
    expect(googlePassesConsent(SIGNUP)).toBe(true);
  });

  it("signup: register.ts honours mengantarConsent=1 and provision.ts queues every store while recording consent only when true", () => {
    expect(REGISTER).toMatch(/formData\s*\.\s*get\s*\(\s*"mengantarConsent"\s*\)\s*===\s*"1"/);
    expect(PROVISION).toMatch(/await\s+enqueueMengantarConnect\s*\(\s*r\s*\.\s*storeId\s*,\s*\{[^}]*actorUserId\s*:\s*input\s*\.\s*mengantarConsent\s*\?\s*r\s*\.\s*userId\s*:\s*null/);
    expect(PROVISION).not.toMatch(/if\s*\(\s*r\s*\.\s*shippingProvider\s*===\s*"[^"]*"\s*\)\s*\{\s*await\s+enqueueMengantarConnect/);
  });

  it("mutation proof: the signup & impersonation guards fire RED against mutated copies", () => {
    const stepOnly = SIGNUP.replace(/<\s*MengantarConsent\s+action\s*=\s*"signup"\s*\/\s*>/, "{ step === 2 && < MengantarConsent action = \"signup\" / > }");
    expect(sentenceUnconditionalAfterForm(stepOnly)).toBe(false);
    const missingHidden = SIGNUP.replace(/name\s*=\s*"mengantarConsent"\s+value\s*=\s*"1"/, "name = \"other\" value = \"0\"");
    expect(formPostsConsent(missingHidden)).toBe(false);
    const strippedImp = ACTIONS.replace(/if\s*\(\s*session\s*\.\s*imp\s*\)\s*return\s*\{\s*ok\s*:\s*false[^}]*\}\s*;/g, "");
    expect(impersonationBlockedBeforeConnect(strippedImp, "connectMengantar")).toBe(false);
    expect(impersonationBlockedBeforeConnect(strippedImp, "saveMengantarEmailAndConnect")).toBe(false);
  });

  it("the Pengaturan card renders the connect sentence whenever a connect button can be pressed", () => {
    expect(CARD).toMatch(/\{\s*canConnect\s*&&\s*<\s*MengantarConsent\s+action\s*=\s*"connect"\s*\/\s*>\s*\}/);
    expect(CARD).toMatch(/\{\s*canConnect\s*&&\s*\(\s*<\s*Button/);
  });

  it("links Mengantar's own Terms and Privacy pages (verified live 2026-11-11)", () => {
    expect(CONSENT).toContain('"https://www.mengantar.com/terms/"');
    expect(CONSENT).toContain('"https://www.mengantar.com/privacy-policy/"');
    expect(CONSENT).toMatch(/rel="noopener noreferrer"/);
  });

  it("connectMengantar AND saveMengantarEmailAndConnect refuse an operator in \"Buka Dashboard Seller\"", () => {
    expect(impersonationBlockedBeforeConnect(ACTIONS, "connectMengantar")).toBe(true);
    expect(impersonationBlockedBeforeConnect(ACTIONS, "saveMengantarEmailAndConnect")).toBe(true);
  });
});
