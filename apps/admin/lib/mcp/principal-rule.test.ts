import { describe, expect, it } from "vitest";
import { can } from "@/lib/rbac-policy";
import { decidePrincipal, type PrincipalRow } from "./principal-rule";

/** MCP-4: the bearer refusal table (plan §8 "principal refusals table"), one row per reason, plus the happy path. */
const ISS = "https://app.tokophi.com";
const NOW = new Date("2026-12-21T10:00:00Z");
const base: PrincipalRow = {
  kind: "access",
  tokenExpiresAt: new Date("2026-12-21T10:30:00Z"),
  tokenRevokedAt: null,
  grantId: "g1",
  storeId: "s1",
  userId: "u1",
  scopes: ["orders:read"],
  resource: `${ISS}/mcp`,
  grantCreatedAt: new Date("2026-12-20T00:00:00Z"),
  grantRevokedAt: null,
  clientId: "dcr_x",
  role: "admin",
  passwordChangedAt: null,
};
const decide = (over: Partial<PrincipalRow> | undefined) =>
  decidePrincipal(over === undefined ? undefined : { ...base, ...over }, ISS, NOW, can, (id) => id === "s1");

describe("decidePrincipal", () => {
  it("accepts a live access token for an owner or admin, taking store and role from the rows", () => {
    for (const role of ["owner", "admin"]) {
      const r = decide({ role });
      expect(r).toEqual({
        ok: true,
        principal: {
          storeId: "s1",
          userId: "u1",
          role,
          scopes: ["orders:read"],
          grantId: "g1",
          clientId: "dcr_x",
          expiresAt: Math.floor(base.tokenExpiresAt.getTime() / 1000),
        },
      });
    }
  });
  it("a password rotated BEFORE the grant does not end it", () => {
    expect(decide({ passwordChangedAt: new Date("2026-12-19T00:00:00Z") }).ok).toBe(true);
  });

  const refusals: [string, Partial<PrincipalRow> | undefined][] = [
    ["unknown", undefined],
    ["not_access", { kind: "refresh" }],
    ["revoked", { tokenRevokedAt: new Date("2026-12-21T09:00:00Z") }],
    ["expired", { tokenExpiresAt: NOW }],
    ["grant_revoked", { grantRevokedAt: new Date("2026-12-21T09:00:00Z") }],
    ["wrong_resource", { resource: `${ISS}/other` }],
    ["wrong_resource", { resource: "https://evil.example/mcp" }],
    ["store_closed", { storeId: "s2" }],
    ["member_removed", { role: null }],
    ["role_cannot_connect", { role: "staff" }],
    ["role_cannot_connect", { role: "cs" }],
    ["role_cannot_connect", { role: "superuser" }],
    ["password_changed", { passwordChangedAt: new Date("2026-12-21T09:00:00Z") }],
    ["password_changed", { passwordChangedAt: base.grantCreatedAt }], // same instant → refused
  ];
  for (const [reason, over] of refusals) {
    it(`refuses: ${reason} ${JSON.stringify(over ?? null)}`, () => {
      const r = decide(over);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe(reason);
    });
  }
});
