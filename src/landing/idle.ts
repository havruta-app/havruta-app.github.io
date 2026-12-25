/** After the words, the picture and the buttons are on the screen, and the browser has a free moment. */
export function whenIdle(run: () => void) {
  let stop = () => {};
  const a = requestAnimationFrame(() => { const b = setTimeout(() => {
    if (typeof requestIdleCallback === "undefined") { const c = setTimeout(run, 250); stop = () => clearTimeout(c); }
    else { const c = requestIdleCallback(run, { timeout: 1500 }); stop = () => cancelIdleCallback(c); }
  }, 60); stop = () => clearTimeout(b); });
  stop = () => cancelAnimationFrame(a);
  return () => stop();
}
