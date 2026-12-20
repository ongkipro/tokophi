import { clearsRank } from "./platform-rank";

/**
 * Who may set a ticket's assignee (SUPPORT-CENTER). `support` may take a ticket or let go of its OWN;
 * anything that touches SOMEONE ELSE — handing it to a colleague, or taking it from one — is `admin`+.
 * Pure on purpose: `assignTicket` calls it after `platformGate("support")`, and the test pins it.
 */
export function mayAssign(role: string, self: string, current: string | null, next: string | null): boolean {
  const touchesOthers = (next !== null && next !== self) || (current !== null && current !== self);
  return !touchesOthers || clearsRank(role, "admin");
}
