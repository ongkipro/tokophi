import { describe, expect, it } from "vitest";
import { parseChatCursor, parseIsoCursorTimestamp } from "./chat-cursor";

const VALID_ID = "11111111-2222-4333-8444-555555555555";

describe("chat cursor parsing preserves Postgres microsecond precision (O-25)", () => {
  it("keeps 6-digit microsecond UTC timestamps intact instead of truncating to milliseconds", () => {
    const raw = "2026-12-02T07:10:11.123456Z";
    expect(parseIsoCursorTimestamp(raw)).toBe(raw);
    expect(parseChatCursor(`${raw},${VALID_ID}`)).toEqual({ ts: raw, id: VALID_ID });
  });

  it("normalises offset timestamps to ISO UTC and accepts 3-digit millisecond cursors", () => {
    expect(parseIsoCursorTimestamp("2026-12-02T14:10:11.123+07:00")).toBe("2026-12-02T07:10:11.123Z");
    expect(parseIsoCursorTimestamp("2026-12-02T07:10:11.123Z")).toBe("2026-12-02T07:10:11.123Z");
  });

  it("does not pass calendar rollovers straight to Postgres as raw text", () => {
    const rolled = parseIsoCursorTimestamp("2026-02-31T00:00:00.123456Z");
    expect(rolled).not.toBe("2026-02-31T00:00:00.123456Z");
  });

  it("rejects malformed timestamps and non-UUID cursor ids", () => {
    expect(parseIsoCursorTimestamp("")).toBeNull();
    expect(parseIsoCursorTimestamp("not-a-date")).toBeNull();
    expect(parseChatCursor("2026-12-02T07:10:11.123456Z,not-a-uuid")).toBeNull();
    expect(parseChatCursor("not-a-date," + VALID_ID)).toBeNull();
    expect(parseChatCursor(null)).toBeNull();
  });
});
