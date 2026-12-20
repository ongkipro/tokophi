import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { textWithoutComments } from "./source-code";

// 🔴 A <form> that carries a password must never be able to submit as a GET.
//
// Found in the browser 2026-12-20: the Seller login, Seller signup and (briefly) Super Admin login
// used `<form onSubmit={…}>` with no `action`, to stop React 19 resetting the fields. Before
// hydration `onSubmit` does nothing, so a quick tap submitted NATIVELY — method GET, to the page's
// own URL — and the email and password landed in the address bar, the browser history and every
// proxy/CDN log. Keeping `action={serverAction}` makes React render a POST to the action, and the
// hydrated `onSubmit` still calls `preventDefault` and dispatches the same action itself.
//
// Scans every .tsx/.astro under apps/ (no hardcoded list). A file "carries a password" when it renders
// a `type="password"` input, a `name="password"` field or the shared `PasswordInput`. Each <form>
// opening tag in such a file must name `action=` (React action or URL) or `method="post"`.
// Reads comment-stripped TEXT: the claim is about emitted markup attributes.

const ROOT = join(__dirname, "..");
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === "dist" || name.startsWith(".")) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(tsx|astro)$/.test(name) && !/\.test\.tsx$/.test(name)) files.push(p);
  }
};
walk(join(ROOT, "apps"));

// The lexer re-emits tokens with a space between each (`< form action = { action }`), so every
// pattern tolerates whitespace, and an arrow `=>` inside an attribute does not end the tag.
const carriesPassword = (src: string) => /type\s*=\s*["']password["']|name\s*=\s*["']password["']|<\s*PasswordInput\b/.test(src);
const formsWithoutPost = (src: string): string[] =>
  [...src.matchAll(/<\s*form\b(?:=>|[^>])*>/g)]
    .map((m) => m[0])
    // Only a Server Action (`action={fn}`, which React renders as a POST before hydration) or an explicit
    // `method="post"` counts. A plain URL `action="/x"` still submits as GET (review 2026-12-20).
    .filter((tag) => !/\baction\s*=\s*\{\s*(?!["'`])/.test(tag) && !/method\s*=\s*["']post["']/i.test(tag))
    // The one named exception: a search box that says so twice (`role="search"` + `method="get"`) —
    // the Super Admin shell's store search, whose file also holds the password dialog's inputs.
    .filter((tag) => !(/role\s*=\s*["']search["']/.test(tag) && /method\s*=\s*["']get["']/i.test(tag)));

describe("password forms always POST", () => {
  it("scans the app tree", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => carriesPassword(textWithoutComments(readFileSync(f, "utf8")))).length).toBeGreaterThan(3);
  });
  it("no form in a file that renders a password field can fall back to GET", () => {
    const offenders = files.flatMap((f) => {
      const src = textWithoutComments(readFileSync(f, "utf8"));
      return carriesPassword(src) ? formsWithoutPost(src).map((tag) => `${relative(ROOT, f)}: ${tag.slice(0, 80)}`) : [];
    });
    expect(offenders).toEqual([]);
  });
  it("goes red on the shape that shipped", () => {
    expect(formsWithoutPost('<form onSubmit={submit} noValidate className="x">')).toHaveLength(1);
    expect(formsWithoutPost("< form onSubmit = { submit } onInput = { ( ) => setX ( null ) } noValidate >")).toHaveLength(1);
    expect(formsWithoutPost('<form action={action} onSubmit={submit}>')).toHaveLength(0);
    expect(formsWithoutPost('<form method="post" class="x">')).toHaveLength(0);
    expect(formsWithoutPost('<form action="/api/login" onSubmit={submit}>')).toHaveLength(1);
    expect(formsWithoutPost("< form action = { action } >")).toHaveLength(0);
    expect(formsWithoutPost('<form action={"/api/login"}>')).toHaveLength(1);
    expect(formsWithoutPost('<form action="/toko" method="get" role="search">')).toHaveLength(0);
    expect(formsWithoutPost('<form action="/toko" method="get">')).toHaveLength(1);
  });
});
