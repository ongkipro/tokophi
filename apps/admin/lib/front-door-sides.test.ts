// The two front doors must not read as one page: /login puts the form on the RIGHT (light blueprint
// panel on the left), /daftar on the LEFT (dark address-plate panel on the right). Owner request
// 2026-12-18. Also: the owner asked for every "tanpa kartu kredit" line to go — the signup panel
// carried one the landing sweep did not reach.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../test/source-code";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("front doors", () => {
  it("/login sets the form on the right, /daftar leaves the default (left)", () => {
    expect(codeOnly(read("app/login/page.tsx"))).toMatch(/formSide\s*=\s*"right"/);
    expect(codeOnly(read("app/daftar/page.tsx"))).not.toMatch(/formSide/);
  });

  it("the shell draws a different panel per side", () => {
    const shell = codeOnly(read("components/admin/front-door/front-door-shell.tsx"));
    expect(shell).toMatch(/<\s*WelcomePanel\s*\/\s*>/);
    expect(shell).toMatch(/AddressPlate/);
  });

  // /daftar must fit one desktop screen (owner request 2026-12-18; measured before: step 1 was 1115px tall at
  // 1440x900). Two things keep it that way and both are easy to undo by accident.
  it("/daftar opts into the wide shell, /login does not", () => {
    expect(codeOnly(read("app/daftar/page.tsx"))).toMatch(/<\s*FrontDoorShell[^>]*\bwide\b/s);
    expect(codeOnly(read("app/login/page.tsx"))).not.toMatch(/\bwide\b/);
  });

  it("a signup step is a grid ONLY while active: `lg:grid` on a `hidden` step would show every step at once", () => {
    const form = textWithoutComments(read("app/daftar/daftar-form.tsx"));
    // Each step container picks its whole class string by step; none may carry lg:grid and hidden together.
    expect(form).not.toMatch(/["`'][^"`']*\bhidden\b[^"`']*\blg:grid\b|["`'][^"`']*\blg:grid\b[^"`']*\bhidden\b/);
    expect(form.match(/step === [012] \? "flex flex-col gap-4 lg:grid/g)?.length).toBe(3);
  });

  it("no front-door copy mentions a credit card (text, not code: this is emitted markup)", () => {
    for (const f of ["components/admin/front-door/front-door-shell.tsx", "components/admin/front-door/welcome-panel.tsx", "app/login/page.tsx", "app/daftar/page.tsx", "app/daftar/daftar-form.tsx"]) {
      expect(textWithoutComments(read(f)), f).not.toMatch(/kartu kredit/i);
    }
  });
});
