import { canSealTotpSecret } from "@tokophi/lib/second-factor";
import type { PlatformSession } from "./platform-session";

/**
 * WHO must have a second factor before using the control plane (owner ruling 2026-12-20).
 *
 * `owner` only, for now: it is the rank that hands over a merchant's account, resets operators'
 * passwords and changes platform money settings, and the one an attacker with a leaked password
 * wants. `admin` and `support` may enrol and are then held to it at sign-in like anyone else, but
 * are not forced — widening this is one line here, and the tests pin which ranks it covers.
 *
 * Pure on purpose: `platformGate` (actions) and `platformRouteGate` (pages) both call it, so the
 * rule cannot drift between the boundary and the redirect.
 */
export const TWO_FACTOR_REQUIRED_ROLES: readonly string[] = ["owner"];

export function mustEnrolTwoFactor(
  s: Pick<PlatformSession, "role" | "twoFactor">,
  // 🔴 Never force what cannot be done. Enrolment REFUSES without `INTEGRATION_TOKEN_KEY` (the secret
  // is sealed), so forcing it then would lock every owner out of the control plane — both gates
  // refuse and the one screen left cannot enrol. Found before the first deploy (2026-12-20): the
  // super-admin container was not given the key at all. Without it the rule waits; the
  // `/keamanan` page says why.
  canEnrol: boolean = canSealTotpSecret(),
): boolean {
  return canEnrol && TWO_FACTOR_REQUIRED_ROLES.includes(s.role) && s.twoFactor !== true;
}
