/**
 * The edge light: a soft sheen on the card under the pointer, and a brighter border near it (.card in index.css).
 * One listener for the whole page writes two numbers on one element per frame; the drawing is CSS.
 * Not on touch screens and not with reduced motion.
 */
let on = false;
export function watchSpotlight() {
  if (on || typeof matchMedia === "undefined" || !matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
  on = true;
  let at: PointerEvent | null = null;
  addEventListener("pointermove", (e) => {
    if (!at) requestAnimationFrame(() => {
      const el = (at!.target as Element | null)?.closest?.<HTMLElement>(".card, .spot");
      if (el) { const r = el.getBoundingClientRect(); el.style.setProperty("--mx", `${Math.round(at!.clientX - r.left)}px`); el.style.setProperty("--my", `${Math.round(at!.clientY - r.top)}px`); }
      at = null;
    });
    at = e as PointerEvent;
  }, { passive: true });
}
