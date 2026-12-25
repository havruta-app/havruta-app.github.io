import { beforeAll, describe, expect, it } from "vitest";
import { conditioned, paneRule } from "../src/workspace/paneStyles";
import { NEW_TAB, close, closeOthers, open, reorder, swap } from "../src/workspace/actions";
import { MAX_TABS, clampRatio, cleanRoute, closeSplitIn, focusedId, fresh, outside, parse, show, type WorkspaceState } from "../src/workspace/workspaceStore";
import { clickMeans, ratioAt } from "../src/workspace/WorkspaceTabBar";

const routes = (s: WorkspaceState) => s.tabs.map((t) => t.route);
const at = (s: WorkspaceState, route: string) => s.tabs.find((t) => t.route === route)!.id;
const main = (s: WorkspaceState) => s.tabs.find((t) => t.id === s.activeTabId)!.route;
const side = (s: WorkspaceState) => s.tabs.find((t) => t.id === s.secondaryTabId)?.route ?? null;

let three: WorkspaceState;
beforeAll(() => { three = open(open(fresh("#/grades"), "#/calendar")!, "#/notes")!; });

describe("tabs", () => {
  it("opens beside the tab in use and shows it, or stays when asked to", () => {
    expect(routes(three)).toEqual(["#/grades", "#/calendar", "#/notes"]);
    expect(main(three)).toBe("#/notes");
    const behind = open(show(three, at(three, "#/grades")), "#/focus", { activate: false })!;
    expect(routes(behind)).toEqual(["#/grades", "#/focus", "#/calendar", "#/notes"]);
    expect(main(behind)).toBe("#/grades");
  });
  it("goes to a tab that already shows the address, unless a copy was asked for", () => {
    const again = open(three, "#/grades")!;
    expect(again.tabs).toHaveLength(3); expect(main(again)).toBe("#/grades");
    expect(open(three, "#/grades", { duplicate: true })!.tabs).toHaveLength(4);
  });
  it("stops at the limit", () => {
    let s = fresh();
    for (let i = 1; i < MAX_TABS; i++) s = open(s, `#/course/${i}`)!;
    expect(s.tabs).toHaveLength(MAX_TABS);
    expect(open(s, "#/focus")).toBeNull();
    expect(open(s, "#/course/3")).not.toBeNull(); // already open: no new tab needed
  });
  it("closes to the neighbour, and the last one becomes the home screen", () => {
    const s = close(three, at(three, "#/notes"));
    expect(main(s)).toBe("#/calendar"); expect(s.closed).toEqual(["#/notes"]);
    const last = close(close(s, at(s, "#/calendar")), at(s, "#/grades"));
    expect(routes(last)).toEqual(["#/"]); expect(last.closed).toEqual(["#/grades", "#/calendar", "#/notes"]);
  });
  it("closing others keeps this one and the pinned ones", () => {
    const pinned = { ...three, tabs: three.tabs.map((t, i) => (i === 0 ? { ...t, pinned: true } : t)) };
    const s = closeOthers(pinned, at(three, "#/calendar"));
    expect(routes(s)).toEqual(["#/grades", "#/calendar"]); expect(main(s)).toBe("#/calendar");
  });
  it("an empty new tab is not worth reopening", () => {
    const s = open(three, NEW_TAB)!;
    expect(close(s, at(s, NEW_TAB)).closed).toEqual([]);
  });
  it("reorders", () => expect(routes(reorder(three, 0, 2))).toEqual(["#/calendar", "#/notes", "#/grades"]));
});

describe("split view", () => {
  const split = () => open(show(three, at(three, "#/grades")), "#/calendar", { inSplit: true })!;
  it("puts the address on the second side and works there", () => {
    const s = split();
    expect([main(s), side(s), s.focusedPane]).toEqual(["#/grades", "#/calendar", "secondary"]);
    expect(s.tabs).toHaveLength(3);
  });
  it("shows the same address twice as two tabs", () => {
    const s = open(fresh("#/grades"), "#/grades", { inSplit: true })!;
    expect(routes(s)).toEqual(["#/grades", "#/grades"]); expect(s.activeTabId).not.toBe(s.secondaryTabId);
  });
  it("another tab opens in the pane in use; a visible one only moves the focus", () => {
    const s = show(split(), at(three, "#/notes"));
    expect([main(s), side(s)]).toEqual(["#/grades", "#/notes"]);
    const back = show(s, at(three, "#/grades"));
    expect(back.focusedPane).toBe("primary"); expect(side(back)).toBe("#/notes");
  });
  it("closing either side leaves the other one on the whole screen", () => {
    const s = split();
    const a = close(s, s.secondaryTabId!), b = close(s, s.activeTabId);
    expect([main(a), side(a), a.focusedPane]).toEqual(["#/grades", null, "primary"]);
    expect([main(b), side(b), b.focusedPane]).toEqual(["#/calendar", null, "primary"]);
    expect(main(closeSplitIn(s, "secondary"))).toBe("#/calendar");
    expect(closeSplitIn(s).tabs).toHaveLength(3);
  });
  it("swapping keeps working in the same screen", () => {
    const s = split(), t = swap(s);
    expect([main(t), side(t)]).toEqual(["#/calendar", "#/grades"]);
    expect(focusedId(t)).toBe(focusedId(s));
  });
  it("measures the divider from the right in Hebrew and from the left in English", () => {
    const box = { left: 100, right: 1100 };
    expect(ratioAt(400, box, false)).toBeCloseTo(0.3); expect(ratioAt(400, box, true)).toBeCloseTo(0.7);
    expect(ratioAt(0, box, false)).toBe(0.28); expect(clampRatio(NaN)).toBe(0.5);
  });
});

describe("what is saved", () => {
  it("comes back the same", () => expect(parse(JSON.stringify(three))).toEqual(three));
  it("ignores anything broken", () => {
    for (const bad of [null, "", "{", "[]", "{}", '{"tabs":[]}', JSON.stringify({ ...three, activeTabId: "x" }), JSON.stringify({ ...three, tabs: [three.tabs[0], three.tabs[0]], activeTabId: three.tabs[0].id })]) expect(parse(bad)).toBeNull();
    const s = parse(JSON.stringify({ ...three, secondaryTabId: "gone", focusedPane: "secondary", splitRatio: 9, closed: [1, "javascript:x"] }))!;
    expect([s.secondaryTabId, s.focusedPane, s.splitRatio, s.closed]).toEqual([null, "primary", 0.72, []]);
  });
  it("never keeps shared items, invitations or pairing keys", () => {
    for (const h of ["#/s/abc", "#/join/k", "#/about", "#pair=xyz"]) expect(outside(h)).toBe(true);
    for (const h of ["#/", "#", "", "#/schedule", "#/settings#set-cloud", "#/course/a%3A1?tab=notes"]) expect(outside(h)).toBe(false);
    expect(parse(JSON.stringify({ ...three, tabs: [...three.tabs, { id: "z", route: "#/s/secret" }] }))!.tabs).toHaveLength(3);
    expect(cleanRoute("#")).toBe("#/");
  });
});

describe("clicks on links", () => {
  const e = { button: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  it("Ctrl, Cmd and the middle button open a tab, Alt splits, anything else is a plain click", () => {
    expect([clickMeans({ ...e, ctrlKey: true }), clickMeans({ ...e, metaKey: true }), clickMeans({ ...e, button: 1 }), clickMeans({ ...e, altKey: true }), clickMeans(e), clickMeans({ ...e, shiftKey: true }), clickMeans({ ...e, button: 2 })])
      .toEqual(["tab", "tab", "tab", "split", null, null, null]);
  });
});

describe("screens answer to their pane's width", () => {
  it("knows which queries matter", () => {
    expect(paneRule("(width >= 64rem)")).toEqual({ from: "pn-l" }); expect(paneRule("(min-width: 640px)")).toEqual({ from: "pn-s" });
    expect(paneRule("(max-width: 639px)")).toEqual({ phone: "pn-s" }); expect(paneRule("(pointer: coarse)")).toBeNull(); expect(paneRule("(min-width: 400px)")).toBeNull();
  });
  it("adds the condition to every selector, before ::before and ::after", () => {
    expect(conditioned(".x:hover::after, .lg\\:flex", ":where(.p *)")).toBe(".x:hover:where(.p *)::after,.lg\\:flex:where(.p *)");
    expect(conditioned(":is(.a, .b) c", ":where(.p *)")).toBe(":is(.a, .b) c:where(.p *)");
  });
});
