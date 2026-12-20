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

export function isDemo(): boolean {
  try { return sessionStorage.getItem(FLAG) === "1"; } catch { return false; }
}
export function dbName(): string { return isDemo() ? DEMO_DB : REAL_DB; }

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
  sessionStorage.removeItem(PIN);
  await dropDemoDb();
  location.hash = next;
  location.reload();
}
