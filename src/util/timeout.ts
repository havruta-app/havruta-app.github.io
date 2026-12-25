/** A request that never ends would hold everything that waits for it. Undefined where the browser has no AbortSignal.timeout. */
export const within = (ms: number): AbortSignal | undefined => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(ms) : undefined);
/** The caller's own "stop", or the time limit, whichever comes first. */
export function stopOr(signal: AbortSignal | null | undefined, ms: number): AbortSignal | undefined {
  const t = within(ms);
  return signal && t && "any" in AbortSignal ? AbortSignal.any([signal, t]) : signal ?? t;
}
