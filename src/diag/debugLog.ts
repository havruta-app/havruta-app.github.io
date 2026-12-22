/**
 * Anonymous debug log: what a user can send when Havruta misbehaves at their institution.
 * Collected: app version, browser, per-account connection state and counts, which sync parts failed, and recent
 * warnings. Never collected: tokens, keys, names, course titles, grades, post content.
 */

const MAX = 150;
const ring: string[] = [];

/** Remove anything that could identify the user or unlock their accounts. Names are replaced separately. */
export function scrub(text: string): string {
  return text
    .replace(/\b(authorization|cookie|set-cookie|x-api-key|x-goog-api-key)\s*:\s*[^\n]*/gi, "$1: [removed]")
    .replace(/\bbearer\s+[^\s"',]+/gi, "Bearer [removed]")
    .replace(/\b(MoodleSession\w*)=([^;\s"']+)/g, "$1=[removed]")
    .replace(/\b(wstoken|authtoken|token|privatetoken|apikey|api_key|key|password|passport|sesskey|username|userid|user_id)=([^&\s"']+)/gi, "$1=[removed]")
    .replace(/("(?:token|privatetoken|apiKey|api_key|password|authtoken|wstoken|key|secret|nsec|sesskey|username|fullname|email|userid)"\s*:\s*)("[^"]*"|\d+)/gi, '$1"[removed]"')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[api-key]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, "[api-key]")
    .replace(/\bnsec1[0-9a-z]{20,}/g, "[nostr-key]")
    .replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g, "[long-secret]")
    .replace(/\b[a-f0-9]{32,}\b/gi, "[hex-secret]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]");
}

function remember(level: string, args: unknown[]) {
  const text = args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === "string" ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(" ");
  ring.push(`${new Date().toISOString().slice(11, 19)} ${level} ${scrub(text).slice(0, 400)}`);
  if (ring.length > MAX) ring.shift();
}

/** Keep the last warnings and errors in memory (never stored, never sent). */
export function captureConsole() {
  for (const level of ["warn", "error"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => { remember(level.toUpperCase(), args); orig(...args); };
  }
  window.addEventListener("error", (e) => remember("UNCAUGHT", [e.message]));
  window.addEventListener("unhandledrejection", (e) => remember("REJECTION", [e.reason]));
}

/** For the report (debugReport.ts, loaded only when asked for). */
export const recent = (): readonly string[] => ring;
