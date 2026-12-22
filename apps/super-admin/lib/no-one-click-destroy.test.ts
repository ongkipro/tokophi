import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly } from "../../../test/source-code";

// UI-UNIFY phase 4b (2026-11-30) — UI-REVIEW-1116 O-09 for Super Admin. Removing a store member,
// resetting a password (it ends that person's sessions everywhere) and revoking VIP (it can drop a
// never-paid store straight into read-only) ran on ONE click. Each now goes through a confirm dialog
// and the action runs only from its confirm.
//
// SOURCE test: the defect is a missing step between the click and the server action, which nothing
// can import and call. Reads CODE via `codeOnly`, so a comment quoting the old one-click line can
// neither fail it nor satisfy it.

const APP = join(__dirname, "..", "app", "(platform)");
const read = (file: string) => codeOnly(readFileSync(join(APP, file), "utf8"));

/** Every `<attr>={ … }` JSX expression, braces balanced. */
function jsxAttrBodies(code: string, attr: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`\\b${attr}\\s*=\\s*\\{`, "g");
  for (let m = re.exec(code); m; m = re.exec(code)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < code.length && depth > 0; i++) {
      if (code[i] === "{") depth++;
      else if (code[i] === "}") depth--;
    }
    out.push(code.slice(start, i - 1));
  }
  return out;
}

/**
 * The claim: every `onClick` that reaches a guarded handler or action does so THROUGH a confirm opener
 * (`ask(` on the store page, a `set…Ask(` state setter elsewhere), and a `<ConfirmDelete` is rendered.
 */
function violations(code: string, targets: string[]): string[] {
  const errs: string[] = [];
  const reaches = new RegExp(`\\b(${targets.join("|")})\\b`);
  for (const body of jsxAttrBodies(code, "onClick")) {
    if (!reaches.test(body)) continue;
    if (/\bask\s*\(|\bset\w*Ask\s*\(/.test(body)) continue; // opens the confirm, does not act
    errs.push(`onClick reaches ${body.match(reaches)![0]} directly: {${body.trim().slice(0, 120)}}`);
  }
  if (!/<\s*ConfirmDelete\b/.test(code)) errs.push("ConfirmDelete is not rendered");
  return errs;
}

const SCREENS: Record<string, { file: string; targets: string[] }> = {
  "store page": {
    file: "toko/[id]/store-detail.tsx",
    targets: ["removeStoreUser", "resetUser", "resetOwner", "revertVip", "resetStoreUser2fa", "revokeStoreAssistants"],
  },
  "operator team (Pengaturan)": {
    file: "pengaturan/pengaturan-client.tsx",
    targets: ["resetOperator", "resetPlatformAdminPassword", "resetFactor", "resetPlatformAdmin2fa"],
  },
};

describe("Super Admin: no one-click destructive operator action", () => {
  for (const [screen, { file, targets }] of Object.entries(SCREENS)) {
    it(`${screen}: ${targets.join(", ")} only behind a confirm`, () => {
      expect(violations(read(file), targets)).toEqual([]);
    });
  }

  // Mutation proofs: the same predicate on a mutated COPY must go red, or the guard proves nothing.
  it("goes red when a button calls the action directly again", () => {
    // Append a one-click button to a copy: the predicate must flag it.
    const code = read("toko/[id]/store-detail.tsx");
    const mutated = code + "\nconst x = <Button onClick={() => run(() => removeStoreUser(store.id, u.id))} />;";
    expect(violations(mutated, SCREENS["store page"].targets).length).toBeGreaterThan(0);

    const pengaturan = read("pengaturan/pengaturan-client.tsx");
    const direct = pengaturan + "\nconst y = <Button onClick={() => resetOperator(m)} />;";
    expect(violations(direct, SCREENS["operator team (Pengaturan)"].targets).length).toBeGreaterThan(0);
  });
});
