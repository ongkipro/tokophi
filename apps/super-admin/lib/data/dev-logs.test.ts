import { describe, expect, it } from "vitest";
import { DEV_LOGS } from "./dev-logs";

// The Super Admin Update Log reads DEV_LOGS as-is: `[0]` is shown as the current release and the list is
// rendered in array order. So the array itself must be newest-first with unique ids and versions, and every
// entry must be complete — a missing field renders as an empty paragraph to the operator.
const semver = (v: string) => v.replace(/^v/, "").split(".").map(Number);
const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || (a[2] ?? 0) - (b[2] ?? 0);

describe("Update Log data (DEV_LOGS)", () => {
  it("is newest-first by date, and by version within a date", () => {
    for (let i = 1; i < DEV_LOGS.length; i++) {
      const prev = DEV_LOGS[i - 1];
      const cur = DEV_LOGS[i];
      expect(prev.date >= cur.date, `${prev.id} (${prev.date}) before ${cur.id} (${cur.date})`).toBe(true);
      expect(cmp(semver(prev.version), semver(cur.version)) > 0, `${prev.version} must be newer than ${cur.version}`).toBe(true);
    }
  });

  it("has unique ids and versions, real ISO dates, and every text field filled", () => {
    expect(new Set(DEV_LOGS.map((e) => e.id)).size).toBe(DEV_LOGS.length);
    expect(new Set(DEV_LOGS.map((e) => e.version)).size).toBe(DEV_LOGS.length);
    for (const e of DEV_LOGS) {
      expect(e.date, e.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(new Date(`${e.date}T12:00:00Z`).getTime()), e.id).toBe(false);
      expect(e.version, e.id).toMatch(/^v\d+\.\d+\.\d+$/);
      expect(e.surfaces.length, e.id).toBeGreaterThan(0);
      for (const k of ["title", "summary", "problem", "solution", "verification"] as const) expect(e[k].trim().length, `${e.id}.${k}`).toBeGreaterThan(20);
    }
  });
});
