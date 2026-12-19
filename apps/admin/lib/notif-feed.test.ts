import { describe, expect, it } from "vitest";
import { DEFAULT_SOUND, diffFeed, markRead, parseRead, parseSound, soundFor, unreadOf, type Notif } from "./notif-feed";

const order = (n: string): Notif => ({ id: `order-${n}`, kind: "order", title: n, sub: "", href: "/", at: "2026-12-19T10:00:00.000Z" });
const task = (kind: Notif["kind"], count: number): Notif => ({ id: `${kind}-${count}`, kind, title: kind, sub: "", href: "/", at: null, count });

describe("diffFeed", () => {
  it("announces nothing on the first load", () => {
    const d = diffFeed(null, { items: [order("A"), task("shipping", 3)] });
    expect(d).toEqual({ newOrders: [], raised: [] });
    expect(soundFor(d)).toBeNull();
  });
  it("a new order id is an incoming order", () => {
    const d = diffFeed({ items: [order("A")] }, { items: [order("B"), order("A")] });
    expect(d.newOrders.map((n) => n.id)).toEqual(["order-B"]);
    expect(soundFor(d)).toBe("order");
  });
  it("a task whose count rose is raised; one that fell is silent", () => {
    const prev = { items: [task("shipping", 3), task("stock", 2)] };
    const up = diffFeed(prev, { items: [task("shipping", 4), task("stock", 2)] });
    expect(up.raised.map((n) => n.kind)).toEqual(["shipping"]);
    expect(soundFor(up)).toBe("other");
    const down = diffFeed(prev, { items: [task("shipping", 2), task("stock", 2)] });
    expect(down.raised).toEqual([]);
    expect(soundFor(down)).toBeNull();
  });
  it("a task that appears counts as raised from zero", () => {
    expect(diffFeed({ items: [] }, { items: [task("ticket", 1)] }).raised).toHaveLength(1);
  });
  it("an order outranks a raised task for the sound", () => {
    expect(soundFor(diffFeed({ items: [task("stock", 1)] }, { items: [order("A"), task("stock", 2)] }))).toBe("order");
  });
});

describe("read state", () => {
  it("survives junk in storage", () => {
    expect(parseRead(null)).toEqual([]);
    expect(parseRead("{not json")).toEqual([]);
    expect(parseRead('{"a":1}')).toEqual([]);
    expect(parseRead('["x",1,"y"]')).toEqual(["x", "y"]);
  });
  it("marks read without duplicates and stays capped", () => {
    expect(markRead(["a"], ["a", "b"])).toEqual(["a", "b"]);
    const many = Array.from({ length: 400 }, (_, i) => `id-${i}`);
    const out = markRead([], many);
    expect(out).toHaveLength(300);
    expect(out.at(-1)).toBe("id-399");
  });
  it("unreadOf keeps only ids not read", () => {
    expect(unreadOf([order("A"), order("B")], ["order-A"]).map((n) => n.id)).toEqual(["order-B"]);
  });
});

describe("sound preferences", () => {
  it("defaults on, and clamps volume", () => {
    expect(parseSound(null)).toEqual(DEFAULT_SOUND);
    expect(parseSound("nope")).toEqual(DEFAULT_SOUND);
    expect(parseSound('{"order":false,"volume":7}')).toEqual({ order: false, other: true, volume: 1 });
    expect(parseSound('{"volume":-1}').volume).toBe(0);
  });
});
