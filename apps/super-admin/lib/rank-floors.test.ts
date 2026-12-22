import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "../../../test/source-code";
import { minRoleForPath } from "./route-roles";

// UI review 2026-11-16 — four rank holes in `actions.ts`, each one a Server Action whose gate did not
// match who may use it:
//   · `replyTicketAdmin` / `setTicketStatus` gated at the default `admin` while `/tiket` is the SUPPORT
//     rank's own floor — the support desk refused the one rank it exists for ("perlu peran admin").
//   · `setStoreUserRole` gated at `admin` and accepted "owner" — an admin-rank operator could promote
//     a user it had just created (password revealed to it) to OWNER of any store. Handing a merchant's
//     account over is owner-rank on every route (SECURITY.md).
//   · `addStoreUser` wrote `input.role` with no runtime check: a TypeScript union is erased, and a
//     Server Action receives whatever the request carries.
//
// A SOURCE guard, because `actions.ts` is `"use server"` (not importable here) and the defect is which
// rank a call names. It reads `textWithoutComments`, not `codeOnly`: the claim IS a string literal
// (`"support"`, `"owner"`), which `codeOnly` makes inert — the same per-assertion choice
// `store-shipping-provider.test.ts` makes. Comments are stripped, so a commented-out gate cannot pass.

const RAW = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
const TEXT = textWithoutComments(RAW);

function actionSource(src: string, name: string): string {
  const opener = `export async function ${name}`;
  const start = src.indexOf(opener);
  expect(start, `${name} not found — this guard is pointed at the wrong file`).toBeGreaterThan(-1);
  const rest = src.slice(start + opener.length);
  const end = rest.indexOf("export async function");
  return end === -1 ? rest : rest.slice(0, end);
}

/** The FIRST thing awaited in the body is `platformGate("<rank>")`. */
function firstAwaitIsGate(body: string, rank: string): boolean {
  const m = new RegExp(`await\\s+platformGate\\s*\\(\\s*"${rank}"\\s*\\)`).exec(body);
  return !!m && !/\bawait\b/.test(body.slice(0, m.index));
}

const STORE_USERS_UPDATE = /\.\s*update\s*\(\s*schema\s*\.\s*storeUsers\s*\)/;
const STORE_USERS_INSERT = /\.\s*insert\s*\(\s*schema\s*\.\s*storeUsers\s*\)/;

/** Before the role UPDATE: the role is whitelisted, and an owner-rank gate guards any move to/from owner. */
function ownerHandOverGated(body: string): string[] {
  const errs: string[] = [];
  const write = STORE_USERS_UPDATE.exec(body);
  if (!write) return ["no store_users update found"];
  const before = body.slice(0, write.index);
  if (!/!\s*STORE_ROLES\s*\.\s*includes\s*\(\s*role\s*\)/.test(before)) errs.push("role not whitelisted before the write");
  const gate = /await\s+platformGate\s*\(\s*"owner"\s*\)/.exec(before);
  if (!gate) errs.push("no owner-rank gate before the write");
  else {
    const cond = before.slice(before.lastIndexOf("if", gate.index), gate.index);
    if (!/role\s*===\s*"owner"/.test(cond) || !/current\s*\.\s*role\s*===\s*"owner"/.test(cond)) {
      errs.push("the owner gate is not conditioned on BOTH the new and the current role");
    }
  }
  return errs;
}

/** Before the membership INSERT: the role is checked against the add-able list (which excludes owner). */
function addRoleChecked(body: string): boolean {
  const write = STORE_USERS_INSERT.exec(body);
  if (!write) return false;
  return /!\s*ADDABLE_STORE_ROLES\s*\.\s*includes\s*\(\s*input\s*\.\s*role\s*\)/.test(body.slice(0, write.index));
}

describe("Super Admin action gates match who may use them", () => {
  it.each(["replyTicketAdmin", "setTicketStatus"])("%s gates at the /tiket floor (support), first", (name) => {
    expect(minRoleForPath("/tiket")).toBe("support");
    expect(firstAwaitIsGate(actionSource(TEXT, name), "support")).toBe(true);
  });

  it("setStoreUserRole whitelists the role and needs OWNER rank to move anyone to or from owner", () => {
    expect(ownerHandOverGated(actionSource(TEXT, "setStoreUserRole"))).toEqual([]);
  });

  it("addStoreUser checks the role at runtime before inserting the membership", () => {
    expect(addRoleChecked(actionSource(TEXT, "addStoreUser"))).toBe(true);
  });

  it("the role lists are the six store roles, and owner cannot be added", () => {
    const list = /const\s+STORE_ROLES\s*:\s*readonly\s+string\s*\[\s*\]\s*=\s*\[([^\]]*)\]/.exec(TEXT);
    expect(list).not.toBeNull();
    const roles = [...list![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    expect(roles).toEqual(["admin", "advertiser", "cs", "gudang", "owner", "staff"]);
    expect(TEXT).toMatch(/const\s+ADDABLE_STORE_ROLES\s*:\s*readonly\s+string\s*\[\s*\]\s*=\s*STORE_ROLES\s*\.\s*filter\s*\(\s*\(\s*r\s*\)\s*=>\s*r\s*!==\s*"owner"\s*\)/);
  });

  it.each(["resetStoreUser2fa", "resetPlatformAdmin2fa", "resetOwnerPassword", "resetPlatformAdminPassword"])("%s is owner-rank, first", (name) => {
    expect(firstAwaitIsGate(actionSource(TEXT, name), "owner")).toBe(true);
  });

  it("a 2FA reset and its audit line commit in one transaction", () => {
    for (const name of ["resetStoreUser2fa", "resetPlatformAdmin2fa"]) {
      const body = actionSource(TEXT, name);
      const tx = body.slice(body.search(/db\s*\.\s*transaction\s*\(/), body.search(/if\s*\(\s*!\s*done\s*\)/));
      expect(tx, name).toMatch(/clearSecondFactor\s*\(\s*tx\s*,/);
      expect(tx, name).toMatch(/tx\s*\.\s*insert\s*\(\s*schema\s*\.\s*platformActivity\s*\)/);
    }
  });

  // The account is global: staff here may own another store. The rank must follow every membership.
  const ownsAnywhere = (body: string) => {
    const read = /eq\s*\(\s*schema\s*\.\s*storeUsers\s*\.\s*userId\s*,\s*userId\s*\)\s*,\s*eq\s*\(\s*schema\s*\.\s*storeUsers\s*\.\s*role\s*,\s*"owner"\s*\)/.exec(body);
    const gate = /if\s*\(\s*owns\s*\)\s*\{[^}]*platformGate\s*\(\s*"owner"\s*\)/.exec(body);
    const write = body.search(/hashPassword\s*\(\s*pw\s*\)/);
    return !!read && !!gate && read.index < gate.index && gate.index < write;
  };
  it("resetStoreUserPassword needs owner rank when the target owns ANY store", () => {
    const body = actionSource(TEXT, "resetStoreUserPassword");
    expect(ownsAnywhere(body)).toBe(true);
    expect(ownsAnywhere(body.replace(/if\s*\(\s*owns\s*\)/, 'if (target.role === "owner")'))).toBe(false);
  });

  // Proved red on mutated COPIES — the same predicates, so a green above cannot be a guard that
  // matches nothing.
  it("goes red when a gate is reverted, commented out, or moved after the write", () => {
    const reply = actionSource(TEXT, "replyTicketAdmin");
    expect(firstAwaitIsGate(reply.replace(/platformGate\s*\(\s*"support"\s*\)/, "platformGate()"), "support")).toBe(false);
    const commented = textWithoutComments(`export async function replyTicketAdmin(a, b) { // const gate = await platformGate("support");
      const gate = await platformGate(); }`);
    expect(firstAwaitIsGate(actionSource(commented, "replyTicketAdmin"), "support")).toBe(false);

    const role = actionSource(TEXT, "setStoreUserRole");
    expect(ownerHandOverGated(role.replace(/await\s+platformGate\s*\(\s*"owner"\s*\)/, "await platformGate()"))).toContain("no owner-rank gate before the write");
    expect(ownerHandOverGated(role.replace(/current\s*\.\s*role\s*===\s*"owner"/, "false"))).toContain("the owner gate is not conditioned on BOTH the new and the current role");
    expect(ownerHandOverGated(role.replace(/!\s*STORE_ROLES\s*\.\s*includes\s*\(\s*role\s*\)/, "false"))).toContain("role not whitelisted before the write");
    // the gate AFTER the update is no gate
    const gateBlock = /if\s*\(\s*role\s*===\s*"owner"[\s\S]*?\}\s*/.exec(role)![0];
    const moved = role.replace(gateBlock, "").replace(STORE_USERS_UPDATE, (m) => `${gateBlock}\n${m}`);
    expect(moved).not.toBe(role);
    expect(ownerHandOverGated(moved.replace(gateBlock, "")).length).toBeGreaterThan(0);

    const add = actionSource(TEXT, "addStoreUser");
    expect(addRoleChecked(add.replace(/!\s*ADDABLE_STORE_ROLES\s*\.\s*includes\s*\(\s*input\s*\.\s*role\s*\)/, "false"))).toBe(false);
  });

  it("an operator's own row is recognised in any letter case, as Postgres matches it", () => {
    const own = /adminId\s*\.\s*toLowerCase\s*\(\s*\)\s*===\s*gate\s*\.\s*admin\s*\.\s*adminId\s*\.\s*toLowerCase\s*\(\s*\)/;
    for (const fn of ["resetPlatformAdminPassword", "resetPlatformAdmin2fa"]) expect(actionSource(TEXT, fn), fn).toMatch(own);
    expect("if (adminId === gate.admin.adminId) return").not.toMatch(own);
  });
});
