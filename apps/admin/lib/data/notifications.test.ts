import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { codeOnly, textWithoutComments } from "../../../../test/source-code";

// The notification feed (2026-12-19). Behaviour is exercised in a browser (BUILD-LOG); these pin the
// three rules a refactor could drop without any screen looking wrong.
const read = (rel: string) => readFileSync(path.join(__dirname, rel), "utf8");

describe("notification feed", () => {
  // Raw SQL lives in string literals, which codeOnly blanks: read the comment-stripped text.
  const sqlText = textWithoutComments(read("notifications.ts"));
  it("an order the seller typed in is not news to the seller", () => {
    expect(sqlText).toMatch(/o\.source\s*<>\s*'seller'/);
  });
  it("a cancelled order is not announced", () => {
    expect(sqlText).toMatch(/o\.status\s*<>\s*'batal'/);
  });
  it("order counts come from the dashboard's reader, not a second query", () => {
    expect(codeOnly(read("notifications.ts"))).toMatch(/getDashboardOrderCounts\s*\(\s*\)/);
  });
});

describe("GET /api/admin/notifications", () => {
  const code = codeOnly(read("../../app/api/admin/notifications/route.ts"));
  it("refuses a request with no session before reading anything", () => {
    const session = code.search(/getSession\s*\(\s*\)/);
    const refuse = code.search(/status\s*:\s*401/);
    const feed = code.search(/getNotificationFeed\s*\(\s*\)/);
    expect(session).toBeGreaterThanOrEqual(0);
    expect(refuse).toBeGreaterThan(session);
    expect(feed).toBeGreaterThan(refuse);
  });
});
