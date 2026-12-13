import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";
import { mengantarReadiness, saveMengantarPartnerWith, saveMengantarProductionOriginWith, saveMengantarWebhookSecretWith, type MengantarDeps } from "./mengantar-credentials";

const SECRET = "partner-secret-abcdefghijklmnop-4321"; // tail "4321"
const OWNER = "owner@tokophi.id";
const SBX_ROW = { sandboxPartnerId: "partner-test-id", sandboxPartnerSecret: SECRET };

function deps(overrides: Partial<MengantarDeps> = {}) {
  const d: MengantarDeps = {
    rows: async () => ({ autolaris: null, mengantar: SBX_ROW }),
    env: () => ({ MENGANTAR_ENV: "sandbox" }),
    testPartner: vi.fn(async () => ({ ok: true as const })),
    writePartner: vi.fn(async () => {}),
    writeProductionOrigin: vi.fn(async (o: string | null) => o),
    writeWebhookSecret: vi.fn(async (_e: "sandbox" | "production", s: string | null) => s !== null),
    log: vi.fn(async () => {}),
    ...overrides,
  };
  return d;
}
const logged = (d: MengantarDeps) => (d.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
const refused = () => vi.fn(async () => ({ ok: false as const, error: "UNAUTHORIZED: bad signature" }));

describe("saveMengantarPartnerWith — stored only after a passed read-only probe", () => {
  it("probes THESE values (sandbox origin), then writes and audits the masked tail + operator", async () => {
    const d = deps();
    const r = await saveMengantarPartnerWith(d, OWNER, "sandbox", " partner-test-id ", `  ${SECRET} `);
    expect(r.ok).toBe(true);
    expect(d.testPartner).toHaveBeenCalledWith(expect.objectContaining({ env: "sandbox", partnerId: "partner-test-id", partnerSecret: SECRET, partnerBase: "https://sandbox.mengantar.com" }));
    expect(d.writePartner).toHaveBeenCalledWith("sandbox", "partner-test-id", SECRET);
    const line = logged(d).join("\n");
    expect(line).toContain(OWNER);
    expect(line).toContain("…4321");
    expect(line).not.toContain(SECRET);
  });

  it("REFUSES to store a credential that failed its probe — nothing written, refusal audited", async () => {
    const d = deps({ testPartner: refused() });
    const r = await saveMengantarPartnerWith(d, OWNER, "sandbox", "partner-test-id", SECRET);
    expect(r.ok).toBe(false);
    expect(d.writePartner).not.toHaveBeenCalled();
    expect(logged(d).join("\n")).toContain("DITOLAK");
  });

  it("production has no Partner origin yet: stored, NOT probed, and the reply says it is untested", async () => {
    const d = deps();
    const r = await saveMengantarPartnerWith(d, OWNER, "production", "partner-test-id", SECRET);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/belum bisa diuji/);
    expect(d.testPartner).not.toHaveBeenCalled();
    expect(d.writePartner).toHaveBeenCalledWith("production", "partner-test-id", SECRET);
  });

  it("production WITH an owner-entered origin (0127): the new credential is probed against that origin first", async () => {
    const d = deps({ rows: async () => ({ autolaris: null, mengantar: { productionPartnerOrigin: "https://partner.mengantar.com" } }) });
    const r = await saveMengantarPartnerWith(d, OWNER, "production", "partner-test-id", SECRET);
    expect(r.ok).toBe(true);
    expect(d.testPartner).toHaveBeenCalledWith(expect.objectContaining({ env: "production", partnerBase: "https://partner.mengantar.com", partnerId: "partner-test-id" }));
  });

  it.each([
    ["an unknown env", "staging", "partner-test-id", SECRET],
    ["a malformed partner id", "sandbox", "a b", SECRET],
    ["an empty secret", "sandbox", "partner-test-id", "   "],
    ["a short secret", "sandbox", "partner-test-id", "abc"],
  ])("refuses %s without any probe or write", async (_n, env, id, secret) => {
    const d = deps();
    expect((await saveMengantarPartnerWith(d, OWNER, env, id, secret)).ok).toBe(false);
    expect(d.testPartner).not.toHaveBeenCalled();
    expect(d.writePartner).not.toHaveBeenCalled();
  });
});

describe("mengantarReadiness — partner credential + Partner origin + named MENGANTAR_ENV", () => {
  it("is ready when env is named, origin is known, and partner credential exists", () => {
    expect(mengantarReadiness({ autolaris: null, mengantar: SBX_ROW }, { MENGANTAR_ENV: "sandbox" }).ready).toBe(true);
    expect(mengantarReadiness({ autolaris: null, mengantar: null }, { MENGANTAR_ENV: "sandbox" })).toMatchObject({ ready: false });
  });

  it("blocks when MENGANTAR_ENV is UNSET", () => {
    expect(mengantarReadiness({ autolaris: null, mengantar: SBX_ROW }, {})).toMatchObject({
      ready: false,
      why: expect.stringMatching(/MENGANTAR_ENV belum diset/),
    });
  });
});

const RAW = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
const ACTIONS = codeOnly(RAW);
const ACTIONS_TEXT = textWithoutComments(RAW);

function actionSource(src: string, name: string): string {
  const opener = `export async function ${name}`;
  const start = src.indexOf(opener);
  expect(start, `${name} not found — this guard is pointed at the wrong file`).toBeGreaterThan(-1);
  const rest = src.slice(start + opener.length);
  const end = rest.indexOf("export async function");
  return end === -1 ? rest : rest.slice(0, end);
}

function gatesFirst(body: string, rank: "owner" | null): boolean {
  const call = textWithoutComments(rank ? `await platformGate("${rank}")` : "await platformGate()");
  const at = body.indexOf(call);
  return at > -1 && !/\bawait\b/.test(body.slice(0, at));
}

describe("actions.ts — Mengantar actions gate first and route through the tested module", () => {
  it.each(["saveMengantarPartner", "saveMengantarProductionOrigin", "rotateStoreMengantar", "reconcileMengantarBooking"])("%s gates on platformGate(\"owner\") before anything else is awaited", (name) => {
    expect(gatesFirst(actionSource(ACTIONS_TEXT, name), "owner")).toBe(true);
  });

  it("retryStoreMengantar is admin rank, still gated first", () => {
    expect(gatesFirst(actionSource(ACTIONS_TEXT, "retryStoreMengantar"), null)).toBe(true);
  });

  it("the guard fires against a mutated copy (a read before the gate, or no owner rank)", () => {
    const readFirst = textWithoutComments(`export async function saveMengantarPartner(e, id, s) { const rows = await loadProviderRows(); const gate = await platformGate("owner"); }`);
    const adminRank = textWithoutComments(`export async function saveMengantarPartner(e, id, s) { const gate = await platformGate("admin"); }`);
    const commented = textWithoutComments(`export async function saveMengantarPartner(e, id, s) { // await platformGate("owner")
      const gate = await platformGate(); }`);
    expect(gatesFirst(actionSource(readFirst, "saveMengantarPartner"), "owner")).toBe(false);
    expect(gatesFirst(actionSource(adminRank, "saveMengantarPartner"), "owner")).toBe(false);
    expect(gatesFirst(actionSource(commented, "saveMengantarPartner"), "owner")).toBe(false);
  });

  it("delegates to the tested decisions with the operator's e-mail, audits via logPlatform, never console-logs", () => {
    expect(actionSource(ACTIONS, "saveMengantarPartner")).toMatch(/saveMengantarPartnerWith\s*\(\s*mengantarDeps\s*,\s*gate\s*\.\s*admin\s*\.\s*email/);
    const wiring = ACTIONS.slice(ACTIONS.indexOf("const mengantarDeps"), ACTIONS.indexOf("export async function saveMengantarPartner"));
    expect(wiring).toMatch(/log\s*:\s*logPlatform/);
    expect(wiring).toMatch(/testPartner\s*:/);
    expect(wiring).toMatch(/partnerListSellers\s*\(/);
    for (const name of ["saveMengantarPartner", "saveMengantarProductionOrigin", "retryStoreMengantar", "rotateStoreMengantar"]) {
      expect(actionSource(ACTIONS, name)).not.toMatch(/console\s*\.\s*(log|info|warn|error)/);
    }
  });
});

describe("saveMengantarProductionOriginWith — owner-entered production Partner origin (0127)", () => {
  const PRD_ROW = { productionPartnerId: "partner-prd", productionPartnerSecret: SECRET };
  const prdDeps = (o: Partial<MengantarDeps> = {}) => deps({ rows: async () => ({ autolaris: null, mengantar: PRD_ROW }), ...o });

  it("refuses anything but https://<host>.mengantar.com — nothing written", async () => {
    const d = prdDeps();
    for (const bad of ["http://p.mengantar.com", "https://p.mengantar.com/x", "https://evil.example"]) {
      expect((await saveMengantarProductionOriginWith(d, OWNER, bad)).ok).toBe(false);
    }
    expect(d.writeProductionOrigin).not.toHaveBeenCalled();
  });

  it("with a stored production credential: probes the NEW origin first, then writes the normalised value and audits", async () => {
    const d = prdDeps();
    const r = await saveMengantarProductionOriginWith(d, OWNER, " https://Partner.mengantar.com/ ");
    expect(r.ok).toBe(true);
    expect(d.testPartner).toHaveBeenCalledWith(expect.objectContaining({ env: "production", partnerBase: "https://partner.mengantar.com", partnerId: "partner-prd" }));
    expect(d.writeProductionOrigin).toHaveBeenCalledWith("https://partner.mengantar.com");
    const line = logged(d).join("\n");
    expect(line).toContain(OWNER);
    expect(line).toContain("uji OK");
    expect(line).not.toContain(SECRET);
  });

  it("a failed probe stores NOTHING and the refusal is audited", async () => {
    const d = prdDeps({ testPartner: refused() });
    const r = await saveMengantarProductionOriginWith(d, OWNER, "https://partner.mengantar.com");
    expect(r.ok).toBe(false);
    expect(d.writeProductionOrigin).not.toHaveBeenCalled();
    expect(logged(d).join("\n")).toContain("DITOLAK");
  });

  it("without a production credential: stored untested, and the reply says so", async () => {
    const d = deps();
    const r = await saveMengantarProductionOriginWith(d, OWNER, "https://partner.mengantar.com");
    expect(r.ok).toBe(true);
    expect(d.testPartner).not.toHaveBeenCalled();
    expect(logged(d).join("\n")).toContain("BELUM diuji");
  });

  it("an empty value clears it; the outcome reported is the re-read value", async () => {
    const d = deps();
    const r = await saveMengantarProductionOriginWith(d, OWNER, "   ");
    expect(r.ok).toBe(true);
    expect(d.writeProductionOrigin).toHaveBeenCalledWith(null);
    const stuck = deps({ writeProductionOrigin: vi.fn(async () => "https://old.mengantar.com") });
    expect((await saveMengantarProductionOriginWith(stuck, OWNER, "https://new.mengantar.com")).ok).toBe(false);
  });
});

describe("saveMengantarWebhookSecretWith (0137) — the partner Webhook Secret", () => {
  const WH = "whsec-abcdefghijklmnopqrstuv-9876"; // tail "9876"
  it("stores it per env, audits the masked tail + operator, never the secret", async () => {
    const d = deps();
    const r = await saveMengantarWebhookSecretWith(d, OWNER, "production", `  ${WH} `);
    expect(r.ok).toBe(true);
    expect(d.writeWebhookSecret).toHaveBeenCalledWith("production", WH);
    const line = logged(d).join("\n");
    expect(line).toContain(OWNER);
    expect(line).toContain("…9876");
    expect(line).not.toContain(WH);
    // It is NOT the partner credential: nothing probes the Partner API, nothing writes the partner slot.
    expect(d.testPartner).not.toHaveBeenCalled();
    expect(d.writePartner).not.toHaveBeenCalled();
  });
  it("empty input clears it (route back to dormant) and says so", async () => {
    const d = deps();
    const r = await saveMengantarWebhookSecretWith(d, OWNER, "sandbox", "   ");
    expect(r.ok).toBe(true);
    expect(d.writeWebhookSecret).toHaveBeenCalledWith("sandbox", null);
    expect(logged(d).join("\n")).toContain("DIKOSONGKAN");
  });
  it("refuses an unknown env, a secret with spaces, and a too-short one — nothing written", async () => {
    for (const [env, s] of [["staging", WH], ["sandbox", "has space inside the secret"], ["sandbox", "short"]] as const) {
      const d = deps();
      expect((await saveMengantarWebhookSecretWith(d, OWNER, env, s)).ok).toBe(false);
      expect(d.writeWebhookSecret).not.toHaveBeenCalled();
    }
  });
  it("reports a write that did not stick", async () => {
    const d = deps({ writeWebhookSecret: vi.fn(async () => false) });
    expect((await saveMengantarWebhookSecretWith(d, OWNER, "sandbox", WH)).ok).toBe(false);
  });
});
