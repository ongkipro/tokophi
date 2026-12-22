import { describe, expect, it, vi } from "vitest";

// A malformed id reached `eq(id, …)` and Postgres threw 22P02: a 500 instead of a sentence.
const withTenant = vi.hoisted(() => vi.fn(async () => [{ id: "x" }]));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/rbac", () => ({ requireCapability: async () => ({ storeId: "s1" }) }));
vi.mock("@/lib/tenant", () => ({ withTenant }));
import { deleteSegment, saveSegment } from "./segments";

const input = { name: "VIP", description: "", rule: null };
const ID = "3f0c1f0e-7a52-4a0b-9d0e-0c6f4f5a1b2c";

describe("segment ids are checked before the database", () => {
  it("refuses a malformed id without a query", async () => {
    expect(await saveSegment({ ...input, id: "1042" })).toEqual({ ok: false, error: "Segmen tidak ditemukan. Muat ulang halaman." });
    await deleteSegment("1042");
    expect(withTenant).not.toHaveBeenCalled();
  });
  it("lets a real id and a new segment through", async () => {
    expect((await saveSegment({ ...input, id: ID })).ok).toBe(true);
    expect((await saveSegment(input)).ok).toBe(true);
    await deleteSegment(ID);
    expect(withTenant).toHaveBeenCalledTimes(3);
  });
});
