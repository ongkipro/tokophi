import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly } from "./source-code";

// UI-UNIFY Phase 7 — every Date formatter in Seller (`apps/admin`) and Super Admin
// (`apps/super-admin`) must pin `timeZone` (or delegate to `@tokophi/lib/format`'s `dateShort` /
// `dateTimeShort`). Without `timeZone`, Node renders UTC during SSR while the browser renders
// Asia/Jakarta (UTC+7), triggering React hydration error #418 and shifting dates across midnight.
// Server modules are held to the same rule since 2026-12-22: the containers run in UTC, so an unpinned
// server date (invoice, suspension log) showed yesterday between 00:00 and 07:00 WIB.
//
// Reads code via `codeOnly()` (comments and string literals inert) so comments quoting old calls
// cannot fail it and string literals cannot satisfy it. Scans EVERY tracked `.ts`/`.tsx`
// module under both apps — no hardcoded file list.

const ROOT = process.cwd();

/** Extract balanced `( ... )` call argument body starting right after the opening `(`. */
function callBody(src: string, openParenIdx: number): string {
  let depth = 1;
  let i = openParenIdx + 1;
  for (; i < src.length && depth > 0; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")") depth--;
  }
  return src.slice(openParenIdx + 1, i - 1);
}

/** Find unpinned Date `toLocale*` calls in a source string. */
function findUnpinnedDateFormatCalls(source: string): string[] {
  const code = codeOnly(source);
  const hits: string[] = [];

  // 1) `toLocaleDateString(...)` and `toLocaleTimeString(...)` are ALWAYS Date methods.
  const dateOnlyRe = /\.\s*(toLocaleDateString|toLocaleTimeString)\s*\(/g;
  for (let m = dateOnlyRe.exec(code); m; m = dateOnlyRe.exec(code)) {
    const args = callBody(code, m.index + m[0].length - 1);
    if (!/\btimeZone\s*:/.test(args)) {
      hits.push(`${m[1]}(${args.trim()})`);
    }
  }

  // 1b) `new Intl.DateTimeFormat(...)` is always a date formatter (tema and kode-daftar slipped past).
  const intlRe = /\bIntl\s*\.\s*DateTimeFormat\s*\(/g;
  for (let m = intlRe.exec(code); m; m = intlRe.exec(code)) {
    const args = callBody(code, m.index + m[0].length - 1);
    if (!/\btimeZone\s*:/.test(args)) hits.push(`Intl.DateTimeFormat(${args.trim()})`);
  }

  // 2) `toLocaleString(...)` can format a number OR a Date; flag it whenever called on
  //    `new Date(...)` OR passed date/time option keys (`day`, `month`, `year`, `hour`, `minute`,
  //    `dateStyle`, `timeStyle`) without `timeZone:`.
  const localeStrRe = /\.\s*toLocaleString\s*\(/g;
  for (let m = localeStrRe.exec(code); m; m = localeStrRe.exec(code)) {
    const args = callBody(code, m.index + m[0].length - 1);
    if (/\btimeZone\s*:/.test(args)) continue;
    const before = code.slice(Math.max(0, m.index - 40), m.index);
    const onNewDate = /\bnew\s+Date\s*\([^)]*\)\s*$/.test(before);
    const hasDateOpts = /\b(?:day|month|year|hour|minute|second|dateStyle|timeStyle)\s*:/.test(args);
    if (onNewDate || hasDateOpts) {
      hits.push(`toLocaleString(${args.trim()})`);
    }
  }

  return hits;
}

function listFiles(): string[] {
  const raw = execFileSync(
    "git",
    ["ls-files", "apps/admin", "apps/super-admin"],
    { cwd: ROOT, encoding: "utf8" },
  );
  return raw
    .split("\n")
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f));
}

describe("UI-UNIFY Phase 7 — no unpinned Date formatter", () => {
  it("every file in apps/admin and apps/super-admin pins timeZone or uses @tokophi/lib/format", () => {
    const files = listFiles();
    expect(files.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const rel of files) {
      const source = readFileSync(join(ROOT, rel), "utf8");
      const hits = findUnpinnedDateFormatCalls(source);
      for (const h of hits) offenders.push(`${rel}: ${h}`);
    }
    expect(offenders).toEqual([]);
  });

  // Mutation self-proofs: confirm the guard catches every banned pattern and ignores comments/numbers.
  it("goes red on unpinned Date calls and ignores pinned calls, numbers, and comments", () => {
    const badDate = `"use client";\nconst s = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric" });`;
    expect(findUnpinnedDateFormatCalls(badDate)).toHaveLength(1);

    const badTime = `"use client";\nconst s = (d: Date) => d.toLocaleTimeString("id-ID", { hour: "2-digit" });`;
    expect(findUnpinnedDateFormatCalls(badTime)).toHaveLength(1);

    const badDateTime = `"use client";\nconst s = (iso: string) => new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short" });`;
    expect(findUnpinnedDateFormatCalls(badDateTime)).toHaveLength(1);

    const badIntl = `const f = new Intl.DateTimeFormat("id-ID", { day: "numeric" });`;
    expect(findUnpinnedDateFormatCalls(badIntl)).toHaveLength(1);

    const pinned = `"use client";\nconst s = (d: Date) => new Date(d).toLocaleString("id-ID", { day: "numeric", timeZone: "Asia/Jakarta" });`;
    expect(findUnpinnedDateFormatCalls(pinned)).toEqual([]);

    const numberFmt = `"use client";\nconst s = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });`;
    expect(findUnpinnedDateFormatCalls(numberFmt)).toEqual([]);

    const commented = `"use client";\n// d.toLocaleDateString("id-ID")\nexport const x = "d.toLocaleDateString('id-ID')";`;
    expect(findUnpinnedDateFormatCalls(commented)).toEqual([]);
  });
});
