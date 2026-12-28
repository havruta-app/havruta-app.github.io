// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { barrelHeld, BarrelSwitch, clampZoom, draws, penSeen, pinch, realPressure, TapGesture } from "../src/pdf-studio/engine/gestures";
import { DEFAULTS, dockAt, KEY, prefs, reload, setPrefs } from "../src/pdf-studio/prefs";

const pen = (buttons: number, button = -1, pressure = 0.4) => ({ pointerType: "pen", button, buttons, pressure });
const finger = { pointerType: "touch", button: 0, buttons: 1, pressure: 0.5 }, mouse = { pointerType: "mouse", button: 0, buttons: 1, pressure: 0.5 };
beforeEach(() => { localStorage.clear(); reload(); });

describe("the pen's side button", () => {
  it("is known in each way browsers report it, and only on a pen", () => {
    expect(barrelHeld(pen(32))).toBe(true); expect(barrelHeld(pen(33))).toBe(true); expect(barrelHeld(pen(0, 5))).toBe(true); expect(barrelHeld(pen(2))).toBe(true);
    expect(barrelHeld(pen(1, 0))).toBe(false); expect(barrelHeld(pen(0))).toBe(false);
    expect(barrelHeld({ ...mouse, button: 2, buttons: 2 })).toBe(false); expect(barrelHeld({ ...finger, buttons: 32 })).toBe(false);
  });
  it("switches to the eraser while held and back to the tool from before", () => {
    const sw = new BarrelSwitch<string>(() => prefs().barrel);
    expect(sw.tool(pen(1, 0), "pen")).toBe("pen");
    expect(sw.tool(pen(33), "pen")).toBe("eraser"); expect(sw.on).toBe(true);
    expect(sw.tool(pen(33), "hl")).toBe("eraser");
    expect(sw.tool(pen(1), "pen")).toBe("pen"); expect(sw.on).toBe(false);
  });
  it("follows the setting, and a finger in the middle does not let go of it", () => {
    setPrefs({ barrel: "lasso" }); const sw = new BarrelSwitch<string>(() => prefs().barrel);
    expect(sw.read(pen(32))).toBe(true); expect(sw.read(pen(32))).toBe(false); expect(sw.read(finger)).toBe(false);
    expect(sw.tool(pen(33), "pen")).toBe("lasso"); expect(sw.read(pen(0))).toBe(true); expect(sw.on).toBe(false);
  });
});

describe("stylus only", () => {
  it("goes on by itself at the first touch of a pen, once", () => {
    expect(penSeen(prefs(), finger)).toBeNull(); expect(penSeen(prefs(), mouse)).toBeNull();
    const p = penSeen(prefs(), pen(1)); expect(p).toEqual({ penOnly: true, penAsked: true }); setPrefs(p!);
    setPrefs({ penOnly: false }); // turned off by hand: it stays off
    expect(penSeen(prefs(), pen(1))).toBeNull(); reload(); expect(prefs().penOnly).toBe(false); expect(penSeen(prefs(), pen(1))).toBeNull();
  });
  it("lets the pen and the mouse draw and leaves the finger to scroll", () => {
    expect([draws(pen(1), true), draws(mouse, true), draws(finger, true), draws(finger, false)]).toEqual([true, true, false, true]);
  });
  it("believes only a pen's pressure", () => { expect(realPressure(pen(1))).toBe(0.4); expect(realPressure(mouse)).toBeUndefined(); expect(realPressure(finger)).toBeUndefined(); });
});

describe("taps with two and three fingers", () => {
  const land = (g: TapGesture, n: number, gap = 20) => { for (let i = 0; i < n; i++) g.down(i, 100 + i * 80, 200, i * gap); };
  const leave = (g: TapGesture, n: number, t: number) => { let r: string | null = null; for (let i = 0; i < n; i++) r = g.up(i, t + i * 5) ?? r; return r; };
  it("two undo, three redo, one and four do nothing", () => {
    for (const [n, want] of [[1, null], [2, "undo"], [3, "redo"], [4, null]] as const) { const g = new TapGesture(); land(g, n); expect(leave(g, n, 120)).toBe(want); }
  });
  it("a hand that shakes a little still taps", () => { const g = new TapGesture(); land(g, 2); g.move(0, 104, 203); expect(leave(g, 2, 130)).toBe("undo"); });
  it("a pinch, a scroll, a rest and fingers that come one after the other are not taps", () => {
    const pinchy = new TapGesture(); land(pinchy, 2); pinchy.move(0, 70, 200); pinchy.move(1, 210, 200); expect(leave(pinchy, 2, 120)).toBeNull();
    const back = new TapGesture(); land(back, 2); back.move(0, 130, 200); back.move(0, 100, 200); expect(leave(back, 2, 120)).toBeNull();
    const rest = new TapGesture(); land(rest, 2); expect(leave(rest, 2, 600)).toBeNull();
    const late = new TapGesture(); land(late, 2, 300); expect(leave(late, 2, 340)).toBeNull();
    const gone = new TapGesture(); land(gone, 2); gone.cancel(); expect(leave(gone, 2, 100)).toBeNull();
  });
  it("starts clean after something that was not a tap", () => { const g = new TapGesture(); land(g, 2); g.move(0, 0, 0); leave(g, 2, 100); g.down(5, 10, 10, 1000); g.down(6, 90, 10, 1010); expect(g.maybe).toBe(true); expect(g.up(5, 1080)).toBeNull(); expect(g.up(6, 1090)).toBe("undo"); });
  it("a pinch says how much and where", () => { const p = pinch({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: -50, y: 0 }, { x: 150, y: 0 }); expect(p.scale).toBe(2); expect(p.x).toBe(50); expect(p.dx).toBe(0); expect(clampZoom(9)).toBe(5); expect(clampZoom(0.1)).toBe(0.5); });
});

describe("where the tools stand", () => {
  const r = { left: 0, top: 0, width: 1000, height: 700 };
  it("goes to the nearest edge, in the direction of the language", () => {
    expect(dockAt(500, 30, r, false)).toBe("top"); expect(dockAt(20, 350, r, false)).toBe("start"); expect(dockAt(980, 350, r, false)).toBe("end");
    expect(dockAt(980, 350, r, true)).toBe("start"); expect(dockAt(20, 350, r, true)).toBe("end");
  });
  it("is remembered on this device", () => { expect(prefs().dock).toBe("top"); setPrefs({ dock: "end" }); reload(); expect(prefs().dock).toBe("end"); });
  it("a damaged setting falls back to the usual one", () => {
    localStorage.setItem(KEY, JSON.stringify({ dock: "ceiling", barrel: 7, favs: [1], w: "x", c: "#123456" })); reload();
    expect(prefs()).toEqual({ ...DEFAULTS, c: "#123456" }); localStorage.setItem(KEY, "{"); reload(); expect(prefs()).toEqual(DEFAULTS);
  });
});
