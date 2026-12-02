import { isUuid } from "./uuid";

// O-25 (UI-REVIEW-1116) — Postgres `timestamptz` stores MICROSECONDS while JS `Date.toISOString()`
// truncates to milliseconds. A cursor rounded through `.toISOString()` turns `.123456Z` into
// `.123Z`, making `(created_at, id) > (cursor_ts, id)` TRUE for the same row on every 5 s poll.
// Keep validated UTC ISO strings with up to 6 fractional digits intact instead of truncating them.
const ISO_UTC_US = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export function parseIsoCursorTimestamp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  // Also reject calendar rollovers like 2026-02-31 that JS Date accepts but Postgres `::timestamptz` rejects.
  if (ISO_UTC_US.test(s) && d.toISOString().slice(0, 19) === s.slice(0, 19)) {
    return s;
  }
  return d.toISOString();
}

export function parseChatCursor(since: string | null | undefined): { ts: string; id: string } | null {
  if (!since) return null;
  const comma = since.indexOf(",");
  if (comma <= 0) return null;
  const ts = parseIsoCursorTimestamp(since.slice(0, comma));
  const id = since.slice(comma + 1).trim();
  if (!ts || !isUuid(id)) return null;
  return { ts, id };
}
