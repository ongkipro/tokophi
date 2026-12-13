import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Seller and Super Admin pages are force-dynamic server renders; without a loading.tsx a
// navigation shows nothing until the server answers. One shared skeleton (one UI library).
const ROOT = path.resolve(__dirname, "../../..");
describe("admin route loading states", () => {
  for (const rel of ["apps/admin/app/(admin)/loading.tsx", "apps/super-admin/app/(platform)/loading.tsx"]) {
    it(`${rel} renders the shared PageSkeleton`, () => {
      const f = path.join(ROOT, rel);
      expect(existsSync(f)).toBe(true);
      expect(readFileSync(f, "utf8")).toMatch(/from\s+"@tokophi\/ui\/admin\/page-skeleton"[\s\S]*<PageSkeleton\b/);
    });
  }
  it("the skeleton announces itself to screen readers", () => {
    const src = readFileSync(path.join(ROOT, "packages/ui/src/components/admin/page-skeleton.tsx"), "utf8");
    expect(src).toMatch(/role="status"/);
    expect(src).toMatch(/className="sr-only">Memuat/);
  });
});
