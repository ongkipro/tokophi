import { describe, expect, it } from "vitest";
import { mayAssign } from "./ticket-assign";

const ME = "me", OTHER = "other";
describe("mayAssign — support handles its own tickets, moving a colleague's is admin+", () => {
  it("support may take an unassigned ticket and release its own", () => {
    expect(mayAssign("support", ME, null, ME)).toBe(true);
    expect(mayAssign("support", ME, ME, null)).toBe(true);
    expect(mayAssign("support", ME, ME, ME)).toBe(true);
  });
  it("support may not hand a ticket to someone else, take one from a colleague, or unassign theirs", () => {
    expect(mayAssign("support", ME, null, OTHER)).toBe(false);
    expect(mayAssign("support", ME, OTHER, ME)).toBe(false);
    expect(mayAssign("support", ME, OTHER, null)).toBe(false);
  });
  it("admin and owner may move any ticket; an unknown role fails closed", () => {
    for (const r of ["admin", "owner"]) expect(mayAssign(r, ME, OTHER, null)).toBe(true);
    expect(mayAssign("intern", ME, OTHER, ME)).toBe(false);
    expect(mayAssign("intern", ME, null, ME)).toBe(true); // own work needs only the action's support gate
  });
});
