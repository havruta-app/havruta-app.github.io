/**
 * Anonymous feature counts (GoatCounter: free, open source, no cookies).
 *
 * Only fixed names from the lists below are ever sent: which screen was opened, which feature was used,
 * and once a day which kinds of things are set up (an institution's id, a cloud provider's name).
 * Never a course, a grade, a name, a token, a link or any text. No user ID: the counter cannot tell
 * two visits from each other beyond its own short-lived, hashed daily visitor count.
 * Off in demo mode, on the owner's devices, when the user turns it off in Settings, and while no
 * counter site is configured.
 */
import { isDemo } from "./demo/mode";
import { notCountedHere } from "./analytics";

/** The owner's GoatCounter site (https://<code>.goatcounter.com). null = nothing is sent. */
/** GoatCounter site code. Only the live site counts, never local copies or tests. */
export const USAGE_SITE: string | null = typeof location !== "undefined" && location.hostname === "havruta-app.github.io" ? "havruta" : null;

export const SCREENS = ["campus", "dashboard", "courses", "course", "calendar", "schedule", "grades", "recordings", "groups", "mail", "messages", "hours", "degree", "free",
  "cards", "notes", "news", "focus", "settings", "connect", "admin", "about", "share", "other"] as const;
export type Action = "exams-to-calendar" | "timetable-to-calendar" | "gcal-sync" | "onboarding" | "connect-pick" | "connect-install" | "connect-login" | "connect-stuck" | "connect-start" | "connect-ok" | "connect-fail" | "pair-ok" | "sync" | "focus-start" | "ai-ask" | "group-create"
  | "group-join" | "room-join" | "post" | "share-link" | "timetable-share" | "mail-connect" | "mail-send" | "cloud-connect" | "install"
  | "submit-draft" | "export-ics";
export type Screen = (typeof SCREENS)[number];

const OFF = "havruta.usage.off";
export const usageOn = () => { try { return localStorage.getItem(OFF) !== "1"; } catch { return false; } };
export const setUsageOn = (on: boolean) => { try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, "1"); } catch { /* private mode */ } };

/** Only short ids made of letters, digits and dashes (an institution id like "il-technion", a provider name). */
const cleanDetail = (s?: string) => (s && /^[a-z0-9-]{1,40}$/.test(s) ? s : undefined);

let sender: (url: string) => void = (url) => { const i = new Image(); i.referrerPolicy = "no-referrer"; i.src = url; };
export const _setSenderForTests = (f: (url: string) => void) => { sender = f; };

function send(path: string, site = USAGE_SITE): boolean {
  if (!site || !usageOn() || notCountedHere()) return false;
  try { if (isDemo()) return false; } catch { /* no sessionStorage */ }
  const q = new URLSearchParams({ p: path, t: path, e: "true", rnd: String(Math.random()).slice(2, 10) });
  sender(`https://${site}.goatcounter.com/count?${q}`);
  return true;
}

// Each screen counts at most once per 10 minutes, so moving around does not inflate it.
const lastScreen = new Map<string, number>();
export function trackScreen(s: Screen, site = USAGE_SITE, now = Date.now()): boolean {
  if (!(SCREENS as readonly string[]).includes(s)) s = "other";
  if ((now - (lastScreen.get(s) ?? 0)) < 10 * 60_000) return false;
  if (!send(`screen/${s}`, site)) return false;
  lastScreen.set(s, now);
  return true;
}

export function track(a: Action, detail?: string, site = USAGE_SITE): boolean {
  const d = cleanDetail(detail);
  return send(d ? `do/${a}/${d}` : `do/${a}`, site);
}

/** Once a day: what this device has set up, as counts of devices ("has/inst/il-technion", "has/mail"). */
export function trackSetup(items: string[], site = USAGE_SITE, today = new Date().toISOString().slice(0, 10)): number {
  const KEY = "havruta.usage.day";
  try { if (localStorage.getItem(KEY) === today) return 0; } catch { return 0; }
  let n = 0;
  for (const it of items) if (/^[a-z0-9/-]{1,60}$/.test(it) && send(`has/${it}`, site)) n++;
  if (n) try { localStorage.setItem(KEY, today); } catch { /* ignore */ }
  return n;
}

/** The screen name for a route, never with the id that follows it. */
export function screenOf(route: string[]): Screen {
  const r = route[0] ?? "";
  if (r === "") return "dashboard";
  if (r === "s") return "share";
  if (r === "notebooks") return "notes";
  return (SCREENS as readonly string[]).includes(r) ? (r as Screen) : "other";
}
