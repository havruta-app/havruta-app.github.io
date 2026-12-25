/**
 * Demo mode: the whole app runs on a separate IndexedDB database ("HavrutaDemoDB") filled with
 * sample Technion-style courses. Nothing is sent: no Moodle, no relays, no cloud, no analytics.
 * The flag lives in sessionStorage, so closing the tab leaves the demo. No imports here: db.ts
 * reads it while it is being created.
 */
export const DEMO_DB = "HavrutaDemoDB";
export const REAL_DB = "havruta";
const FLAG = "havruta.demo";
const PIN = "havruta.demo.pin";
const PRESET = "havruta.demo.preset";
export type DemoPreset = "student" | "staff" | "empty" | "stress";
const PRESETS: DemoPreset[] = ["student", "staff", "empty", "stress"];

/** Which sample data this demo tab was started with (?demo=student|staff|empty|stress). */
export function demoPreset(): DemoPreset {
  try { const p = sessionStorage.getItem(PRESET) as DemoPreset | null; return p && PRESETS.includes(p) ? p : "student"; } catch { return "student"; }
}

/**
 * A link with ?demo=student|staff|empty|stress (in the query or after the #) starts a fresh demo with that data.
 * Read right here, before db.ts opens a database, so the page does not have to load twice. The old demo's PIN is
 * dropped, and startDemo() then clears what that demo left. Only the demo database is touched.
 */
function readDemoLink(): void {
  const fromSearch = new URLSearchParams(location.search).get("demo");
  const hashQ = location.hash.includes("?") ? new URLSearchParams(location.hash.split("?")[1]).get("demo") : null;
  const p = (fromSearch ?? hashQ) as DemoPreset | null;
  if (!p || !PRESETS.includes(p)) return;
  sessionStorage.setItem(FLAG, "1");
  sessionStorage.setItem(PRESET, p);
  sessionStorage.removeItem(PIN);
  const url = new URL(location.href);
  url.searchParams.delete("demo");
  let hash = url.hash.replace(/([?&])demo=[^&]*&?/, "$1").replace(/[?&]$/, "");
  if (p === "staff" && (!hash || hash === "#/")) hash = "#/course/demo-technion%3A1%3A5?tab=staff";
  url.hash = hash;
  history.replaceState(null, "", url.toString());
}
if (typeof location !== "undefined" && typeof history !== "undefined") try { readDemoLink(); } catch { /* storage is blocked: no demo */ }

export function isDemo(): boolean {
  try { return sessionStorage.getItem(FLAG) === "1"; } catch { return false; }
}
export function dbName(): string { return isDemo() ? DEMO_DB : REAL_DB; }

export const hasDemoPin = () => !!sessionStorage.getItem(PIN);
/** A throwaway PIN for the demo vault (it guards nothing real), kept for this tab only. */
export function demoPin(): string {
  let p = sessionStorage.getItem(PIN);
  if (!p) { p = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); sessionStorage.setItem(PIN, p); }
  return p;
}

export function enterDemo(): void {
  sessionStorage.setItem(FLAG, "1");
  location.hash = localStorage.getItem("havruta.pendingPlan") ?? "#/"; // a shared timetable link waits through the reload
  location.reload();
}

function dropDemoDb(): Promise<void> {
  return new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(DEMO_DB);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
}

/** Start the demo over: fresh sample data, same tab. Nothing real is touched. */
export async function resetDemo(): Promise<void> {
  sessionStorage.removeItem(PIN);
  await dropDemoDb();
  location.hash = "#/";
  location.reload();
}

/** Leave the demo: the demo database is deleted; the real one is never touched. */
export async function exitDemo(next = "#/"): Promise<void> {
  sessionStorage.removeItem(FLAG);
  sessionStorage.removeItem(PRESET);
  sessionStorage.removeItem(PIN);
  sessionStorage.removeItem("havruta.tour.seen");
  await dropDemoDb();
  location.hash = next;
  location.reload();
}
