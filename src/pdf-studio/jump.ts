/** Going to a page only once the pages have a place on the screen. Asked for earlier, it waits here and is done by the first layout that is final. Pure. */
export interface Ready { /** Height of the window, 0 before it was measured. */ h: number; pages: number; zoom: number; /** The zoom that fits this window, when the page should fit; a different one means one more layout is coming. */ fits: number | null }
export const laidOut = (r: Ready) => r.h > 0 && r.pages > 0 && (r.fits === null || Math.abs(r.fits - r.zoom) <= 0.001);
export class Jump {
  private wait: { i: number; y: number } | null = null;
  /** Where to go now, or null when it must wait. */
  ask(i: number, y: number, r: Ready) { this.wait = laidOut(r) ? null : { i, y }; return this.wait ? null : { i, y }; }
  /** After each layout: what waited, once. */
  due(r: Ready) { if (!this.wait || !laidOut(r)) return null; const w = this.wait; this.wait = null; return w; }
}
