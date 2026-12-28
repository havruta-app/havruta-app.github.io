/**
 * Look and feel: light / dark / follow the system, and comfortable / compact density.
 * Stored in localStorage (not Dexie) so the tiny script in index.html can apply it before the
 * first paint, with no flash of the wrong theme. Changes reach other open tabs through the
 * storage event.
 */
export type ThemeChoice = "light" | "dark" | "system";
export type Density = "comfortable" | "compact";

const THEME_KEY = "havruta.theme";
const DENSITY_KEY = "havruta.density";

export function getTheme(): ThemeChoice {
  const v = safeGet(THEME_KEY);
  return v === "light" || v === "dark" ? v : "system";
}
export function getDensity(): Density {
  return safeGet(DENSITY_KEY) === "compact" ? "compact" : "comfortable";
}

export function resolvedDark(choice: ThemeChoice = getTheme()): boolean {
  if (choice !== "system") return choice === "dark";
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyLook(): void {
  const root = document.documentElement;
  const dark = resolvedDark();
  root.classList.toggle("dark", dark);
  root.classList.toggle("compact", getDensity() === "compact");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#080f1e" : "#f3f6fc");
}

export function setTheme(choice: ThemeChoice): void {
  safeSet(THEME_KEY, choice === "system" ? null : choice);
  applyLook();
}
export function setDensity(d: Density): void {
  safeSet(DENSITY_KEY, d === "compact" ? d : null);
  applyLook();
}

let started = false;
/** Follow system changes and other tabs. Safe to call more than once. */
export function watchLook(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  applyLook();
  matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => getTheme() === "system" && applyLook());
  window.addEventListener("storage", (e) => {
    if (e.key === null && e.storageArea === localStorage) return location.reload(); // another tab deleted everything from this computer (db/wipe.ts)
    if (e.key === THEME_KEY || e.key === DENSITY_KEY) applyLook();
  });
}

function safeGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
function safeSet(k: string, v: string | null): void {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ }
}
