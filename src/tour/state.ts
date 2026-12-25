/** Tiny tour flags for the first load; the steps and card placement stay in ./steps (loaded with the tour). */
import { isDemo } from "../demo/mode";

/** Seen in this tab (tests and screenshot scripts set it too, to keep the tour away). Leaving the demo clears it. */
export const TOUR_SEEN = "havruta.tour.seen";
const DUE = "havruta.tour.due";
const quiet = <T,>(f: () => T, or: T): T => { try { return f(); } catch { return or; } };

/** Someone just made their Havruta on this device: the tour waits for them on the home screen. */
export const tourOnFirstEntry = (then?: string) => quiet(() => localStorage.setItem(DUE, then || "1"), undefined);
/** Where someone was heading before their first tour ("#/connect"), to go on there when it closes. */
export const tourLeadsTo = () => quiet(() => { const d = localStorage.getItem(DUE) ?? ""; return !isDemo() && d.startsWith("#/") ? d : ""; }, "");
/** By itself: every time the demo is entered, and once in a new Havruta. */
export const tourIsDue = () => quiet(() => !sessionStorage.getItem(TOUR_SEEN) && (isDemo() || !!localStorage.getItem(DUE)), false);
export const tourFinished = () => quiet(() => { sessionStorage.setItem(TOUR_SEEN, "1"); if (!isDemo()) localStorage.removeItem(DUE); }, undefined);
export const startTour = () => window.dispatchEvent(new Event("havruta:tour"));
