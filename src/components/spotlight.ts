/**
 * The edge light: a soft sheen on the card under the pointer, and a brighter border near it (.card in index.css).
 * One listener for the whole page writes two numbers on one element per frame; the drawing is CSS.
 * On a touch screen the light comes on under the finger while it is down. Not with reduced motion.
 */
let on = false;
export function watchSpotlight() {
  if (on || typeof matchMedia === "undefined" || !matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
  on = true;
  let at: PointerEvent | null = null;
  const light = (e: PointerEvent) => {
    if (!at) requestAnimationFrame(() => {
      const el = (at!.target as Element | null)?.closest?.<HTMLElement>(".card, .spot");
      if (el) { const r = el.getBoundingClientRect(); el.style.setProperty("--mx", `${Math.round(at!.clientX - r.left)}px`); el.style.setProperty("--my", `${Math.round(at!.clientY - r.top)}px`); }
      at = null;
    });
    at = e;
  };
  addEventListener("pointerdown", light, { passive: true });
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) addEventListener("pointermove", light, { passive: true });
}
