import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardColumns } from "./components/admin/board-columns";
import { BoardGroup } from "./components/admin/board-group";
import { DistributionBar } from "./components/admin/distribution-bar";
import { StatusCell } from "./components/admin/status-cell";
import { STATUS_TONE_NAMES, STATUS_TONES } from "./components/admin/status-tones";
import { ViewSwitch } from "./components/admin/view-switch";
import { Widget } from "./components/admin/widget";
import { Card } from "./components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./components/ui/table";

// UI-BOARD (2026-12-19). These pin the two promises of the board patterns: a state is never colour
// alone, and a panel or a row is not drawn with a line unless a caller asks for one.

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("status tones", () => {
  it("has the seven tones", () => {
    expect(STATUS_TONE_NAMES).toEqual(["neutral", "info", "progress", "warn", "good", "bad", "done"]);
  });
  it.each(STATUS_TONE_NAMES)("%s renders a glyph AND its word, in both weights", (tone) => {
    expect(STATUS_TONES[tone].glyph).toBeTruthy();
    for (const weight of ["solid", "soft"] as const) {
      const out = html(<StatusCell tone={tone} weight={weight}>Diproses</StatusCell>);
      expect(out).toMatch(/<svg[^>]*aria-hidden="true"/);
      expect(out).toContain("Diproses");
      expect(out).toContain(`data-tone="${tone}"`);
    }
  });
});

describe("surfaces are told apart by tone, not by a line", () => {
  it("a Card has no outline unless asked", () => {
    const plain = html(<Card>x</Card>);
    expect(plain).toContain('data-variant="plain"');
    // The only ring classes present are the ones scoped to the outline variant.
    expect(plain.replace(/data-\[variant=outline\]:ring-[^\s"]+/g, "")).not.toMatch(/\bring-/);
    expect(html(<Card variant="outline">x</Card>)).toContain('data-variant="outline"');
  });
  it("a table row has no rule of its own; the header keeps one", () => {
    const out = html(
      <Table><TableHeader><TableRow><TableHead>A</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell>1</TableCell></TableRow></TableBody></Table>,
    );
    const rows = out.match(/<tr[^>]*>/g)!;
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).not.toMatch(/class="[^"]*(?<![\]:])\bborder-b\b/);
    expect(out).toMatch(/<thead[^>]*class="[^"]*\[&amp;_tr\]:border-b/);
  });
  it("the canvas and the two new tones exist in both themes", () => {
    const css = readFileSync(join(__dirname, "styles", "globals.css"), "utf8");
    for (const block of ["\n:root {", "\n.dark {"]) {
      const body = css.slice(css.indexOf(block), css.indexOf("\n}", css.indexOf(block)));
      for (const t of ["--canvas:", "--progress:", "--done:"]) expect(body, `${t} in ${block.trim()}`).toContain(t);
    }
  });
});

describe("board patterns", () => {
  const segs = [
    { key: "a", label: "Perlu dikirim", value: 3, tone: "warn" as const, href: "/pesanan?status=diproses" },
    { key: "b", label: "Selesai", value: 0, tone: "good" as const },
  ];
  it("DistributionBar: legend carries glyph, word and count; a segment with href is a link", () => {
    const out = html(<DistributionBar segments={segs} />);
    expect(out).toContain('href="/pesanan?status=diproses"');
    expect(out).toContain("Perlu dikirim");
    expect(out).toContain(">3<");
    // Zero-value segment: in the legend, not in the bar.
    expect(out).toContain("Selesai");
    expect(out.match(/flex-grow/g)).toHaveLength(1);
  });
  it("DistributionBar: no items is said in words, not drawn as an empty legend", () => {
    const out = html(<DistributionBar segments={segs.map((s) => ({ ...s, value: 0 }))} emptyLabel="Belum ada pesanan" />);
    expect(out).toContain("Belum ada pesanan");
    expect(out).not.toContain("<ul");
  });
  it("DistributionBar: phone rows are 44 px; columns={1} keeps one column; a segment may bring its own icon", () => {
    const Star = (p: { className?: string }) => <svg data-icon="star" className={p.className} />;
    const out = html(<DistributionBar segments={[{ ...segs[0], icon: Star }, segs[1]]} columns={1} />);
    expect(out).toMatch(/min-h-11[^"]*sm:min-h-9/);
    expect(out).not.toContain("sm:grid-cols-2");
    expect(out).toContain('data-icon="star"');
    expect(html(<DistributionBar segments={segs} />)).toContain("sm:grid-cols-2");
  });
  it("Widget: the title wraps instead of truncating, so an action never cuts it off", () => {
    const out = html(<Widget id="w" title="Status toko yang Anda ikuti" action={<a href="/x">Lihat</a>}>x</Widget>);
    expect(out).toContain("Status toko yang Anda ikuti");
    expect(out).not.toMatch(/<h2[^>]*truncate/);
    expect(out).toMatch(/<header[^>]*flex-wrap/);
  });
  it("BoardGroup is a native details element, open by default, with count and total", () => {
    const out = html(<BoardGroup tone="warn" title="Perlu dikirim" count={25} summary="Rp 9.048.000">rows</BoardGroup>);
    expect(out).toMatch(/<details[^>]*open=""/);
    expect(out).toContain(">25<");
    expect(out).toContain("Rp 9.048.000");
    expect(html(<BoardGroup tone="done" title="Batal" count={0} defaultOpen={false}>rows</BoardGroup>)).not.toMatch(/<details[^>]*open=""/);
  });
  it("ViewSwitch marks the current view and keeps the others as links", () => {
    const out = html(<ViewSwitch current="papan" options={[{ key: "tabel", label: "Tabel", href: "?v=tabel" }, { key: "papan", label: "Papan", href: "?v=papan" }]} />);
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    expect(out).toMatch(/href="\?v=papan"[^>]*aria-current="page"|aria-current="page"[^>]*href="\?v=papan"/);
    expect(out).toContain('href="?v=tabel"');
  });
  it("BoardColumns: an empty column says so instead of rendering nothing", () => {
    const out = html(<BoardColumns emptyLabel="Tidak ada" columns={[{ key: "a", title: "Baru", tone: "info", count: 0, children: <i>never</i> }, { key: "b", title: "Dikirim", tone: "progress", count: 1, children: <b>kartu</b> }]} />);
    expect(out).toContain("Tidak ada");
    expect(out).not.toContain("never");
    expect(out).toContain("kartu");
  });
});
