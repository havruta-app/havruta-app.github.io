/** Pens and fingers: the pen's side button, resting palms, and two- and three-finger taps. Pure; tests/pdfStudioInput.test.ts. */

/** What is read from a pointer event. */
export interface Ptr { pointerType: string; button: number; buttons: number; pressure?: number }

/** The S-Pen's side button (or the eraser end of a pen). Chromium says 32 or button 5; some tablets say 2, like a right click. */
export const barrelHeld = (e: Ptr) => e.pointerType === "pen" && ((e.buttons & 32) !== 0 || e.button === 5 || (e.buttons & 2) !== 0 || (e.button === 2 && e.buttons !== 0));
/** Mice and fingers report a made-up 0.5: only a pen's pressure is real. */
export const realPressure = (e: Ptr) => (e.pointerType === "pen" && e.pressure ? e.pressure : undefined);

/** While the side button is held another tool is in use; letting go brings the one from before back. */
export class BarrelSwitch<T> {
  private held = false;
  constructor(private other: () => T) {}
  /** The tool to use for this event. */
  tool(e: Ptr, chosen: T): T { this.read(e); return this.held ? this.other() : chosen; }
  /** True when the button was pressed or let go just now. */
  read(e: Ptr): boolean { if (e.pointerType !== "pen") return false; const was = this.held; this.held = barrelHeld(e); return was !== this.held; }
  get on() { return this.held; }
  reset() { this.held = false; }
}

/** The first time a pen touches (or hovers), fingers stop drawing. Once only: a choice made by hand is never changed again. */
export function penSeen(p: { penOnly: boolean; penAsked: boolean }, e: Pick<Ptr, "pointerType">): { penOnly: boolean; penAsked: boolean } | null {
  return e.pointerType !== "pen" || p.penAsked ? null : { penOnly: true, penAsked: true };
}
/** Does this pointer draw, or move the page? */
export const draws = (e: Pick<Ptr, "pointerType">, penOnly: boolean) => e.pointerType !== "touch" || !penOnly;

const TAP_MS = 260, TOGETHER_MS = 140, SLOP = 10;
/**
 * Two fingers tapped together: undo. Three: redo. Anything that looks like a pinch, a scroll or a rest is not a tap:
 * all fingers must land almost at once, stay on their spot and leave quickly.
 */
export class TapGesture {
  private at = new Map<number, { x: number; y: number }>();
  private n = 0; private t0 = 0; private bad = false;
  down(id: number, x: number, y: number, t: number) {
    if (!this.at.size) { this.n = 0; this.t0 = t; this.bad = false; }
    this.at.set(id, { x, y }); this.n++;
    if (t - this.t0 > TOGETHER_MS || this.n > 3) this.bad = true;
  }
  move(id: number, x: number, y: number) { const p = this.at.get(id); if (p && Math.hypot(x - p.x, y - p.y) > SLOP) this.bad = true; }
  up(id: number, t: number): "undo" | "redo" | null {
    if (!this.at.delete(id) || this.at.size) return null;
    if (this.bad || t - this.t0 > TAP_MS) return null;
    return this.n === 2 ? "undo" : this.n === 3 ? "redo" : null;
  }
  cancel() { this.bad = true; this.at.clear(); }
  /** Still possibly a tap: nothing should move or zoom yet. */
  get maybe() { return !this.bad && this.at.size > 1; }
}

export interface Pt { x: number; y: number }
/** Two fingers: how much closer or further than at the start, and where their middle is. */
export function pinch(a0: Pt, b0: Pt, a: Pt, b: Pt) {
  const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y) || 1;
  return { scale: Math.hypot(a.x - b.x, a.y - b.y) / d0, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dx: (a.x + b.x - a0.x - b0.x) / 2, dy: (a.y + b.y - a0.y - b0.y) / 2 };
}

/* ---------- zoom ---------- */
export const ZOOM_MIN = 0.5, ZOOM_MAX = 5;
/** 100% is the real size: 96 CSS pixels for 72 points. */
export const PX = 96 / 72;
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
