/** The counter loads on first use, so it stays out of the first screen's code. */
import type { Action, Screen } from "./usage";
export const track = (a: Action, detail?: string) => { void import("./usage").then((m) => m.track(a, detail)).catch(() => {}); };
export const trackScreen = (s: Screen) => { void import("./usage").then((m) => m.trackScreen(s)).catch(() => {}); };
export const screenOf = (route: string[]): Screen => {
  const r = route[0] ?? "";
  return (r === "" ? "dashboard" : r === "s" ? "share" : r === "notebooks" ? "notes" : r) as Screen; // checked against the list when sent
};
