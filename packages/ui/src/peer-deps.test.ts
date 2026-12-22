import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The Astro images install with `--legacy-peer-deps`, which skips PEER dependencies. `recharts` requires
// `react-is` as a peer; nothing declared it, so https://affiliate.tokophi.com/ answered 500 in production
// (2026-12-22) while build, tests and the container healthcheck stayed green. A library this package ships
// must therefore have its required peers declared here too.
type Pkg = {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};
const ui = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as Pkg;
const lock = JSON.parse(readFileSync(new URL("../../../package-lock.json", import.meta.url), "utf8")) as { packages: Record<string, Pkg> };

function missingPeers(pkg: Pkg): string[] {
  const declared = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})]);
  return Object.keys(pkg.dependencies ?? {}).flatMap((dep) => {
    const meta = lock.packages[`node_modules/${dep}`];
    return Object.keys(meta?.peerDependencies ?? {})
      .filter((p) => !meta?.peerDependenciesMeta?.[p]?.optional && !declared.has(p))
      .map((p) => `${dep} needs ${p}`);
  });
}

describe("@tokophi/ui declares the peers its libraries need at runtime", () => {
  // Tiptap is imported by the Seller only, whose image installs peers normally.
  const own = (m: string) => !m.startsWith("@tiptap/");
  it("has no undeclared required peer", () => expect(missingPeers(ui).filter(own)).toEqual([]));
  it("goes red when react-is is dropped again", () => {
    const { "react-is": _drop, ...dependencies } = ui.dependencies ?? {};
    expect(missingPeers({ ...ui, dependencies })).toContain("recharts needs react-is");
  });
  it("resolves react-is from here", () => expect(createRequire(import.meta.url).resolve("react-is")).toContain("react-is"));
});
