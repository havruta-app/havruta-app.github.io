/**
 * Session mode, the page's side: asks the extension to read an approved Moodle site with the browser's own login
 * (extension/session.js). No password, cookie or page key ever arrives here.
 */
import { ExtensionFileError, ExtensionTokenError, detectExtension, extensionOutdated, extensionVersion } from "./extension";
import { MoodleError } from "./client";
import i18next from "i18next";

export const SESSION_VERSION = "0.9.0";
export const extensionSupportsSession = (v: string | null = extensionVersion()) => !!v && !extensionOutdated(v, SESSION_VERSION);

/** Work that starts by itself (a sync when the app opens) must never bring a login tab to the front. */
let quiet = 0;
export async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  quiet++;
  try { return await fn(); } finally { quiet--; }
}
/** Only while the student is waiting for something they just asked for. */
export const interactive = () => quiet === 0 && document.visibilityState === "visible";

type Answer = { ok: boolean; error?: string; detail?: string } & Record<string, unknown>;
function ask(action: string, siteUrl: string, body: Record<string, unknown> = {}, timeoutMs = 4 * 60_000): Promise<Answer> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.data?.type !== "havruta:session-result" || e.data.requestId !== requestId) return;
      end(e.data as Answer);
    };
    const end = (a: Answer) => { clearTimeout(timer); window.removeEventListener("message", onMsg); resolve(a); };
    const timer = setTimeout(() => end({ ok: false, error: "TIMEOUT" }), timeoutMs);
    window.addEventListener("message", onMsg);
    window.postMessage({ type: "havruta:session", action, siteUrl, requestId, ...body }, location.origin);
  });
}

const say = (key: string, code: string) => new MoodleError(i18next.t(`session.${key}`) || code, code);
export const courseClosed = () => say("courseClosed", "course_closed");
export const unsupported = () => say("unsupported", "session_unsupported");
const noExtension = () => say("away", "no_extension");
/** The extension's codes as the errors the rest of the app already understands. */
function moodleError(a: Answer): MoodleError {
  const code = String(a.error ?? "UNKNOWN");
  if (code === "MOODLE") return new MoodleError(String(a.detail || "MOODLE"), String(a.detail ?? ""));
  if (["NEEDS_LOGIN", "EXPIRED", "NOT_CONNECTED", "NO_PERMISSION"].includes(code)) return say("needsLogin", "invalidsesskey");
  if (code === "NETWORK" || code === "OFFLINE" || code === "TIMEOUT") return new MoodleError("CORS_OR_NETWORK", "cors");
  return new MoodleError(code, code.toLowerCase());
}
async function must(action: string, siteUrl: string, body?: Record<string, unknown>): Promise<Answer> {
  if (!(await detectExtension()) || !extensionSupportsSession()) throw noExtension();
  const a = await ask(action, siteUrl, { ...body, interactive: interactive() });
  if (!a.ok) throw moodleError(a);
  return a;
}

export const sessionAjax = async (siteUrl: string, method: string, args: Record<string, unknown>) => (await must("MOODLE_SESSION_AJAX", siteUrl, { method, args })).data;
export async function sessionHtml(siteUrl: string, url: string): Promise<{ html: string; url: string }> {
  const a = await must("MOODLE_SESSION_FETCH_HTML", siteUrl, { url });
  return { html: String(a.html ?? ""), url: String(a.url ?? url) };
}

export interface SessionStatus { connected: boolean; state?: "ok" | "needs_reauth"; keepAlive?: boolean; at?: number }
export const sessionStatus = async (siteUrl: string): Promise<SessionStatus | null> => {
  if (!(await detectExtension()) || !extensionSupportsSession()) return null;
  const a = await ask("MOODLE_SESSION_STATUS", siteUrl, {}, 5000);
  return a.ok ? a as unknown as SessionStatus : null;
};
export const setKeepAlive = (siteUrl: string, on: boolean) => ask("MOODLE_SESSION_KEEPALIVE", siteUrl, { on }, 5000);
/** `keep`: leave the permission to the site, when it is used from now on with a normal token (files still need it). */
export const forgetSession = async (siteUrl: string, keep = false) => { if ((await detectExtension()) && extensionSupportsSession()) await ask("MOODLE_SESSION_FORGET", siteUrl, { on: keep }, 5000); };

/** The next token of a site this student is connected to, taken with the browser's own login. `tab`: a login tab may open in the background. */
export async function askNewToken(siteUrl: string, tab: boolean): Promise<{ token?: string; error?: string }> {
  const a = await ask("MOODLE_TOKEN_RENEW", siteUrl, { tab }, 90_000);
  return a.ok && typeof a.token === "string" ? { token: a.token } : { error: String(a.error ?? "UNKNOWN") };
}

export interface SessionLogin { siteUrl: string; user: { id: number; fullname: string }; token?: string }
/** Approval, login and (when the site has one after all) the normal token. The student does it in a tab of their own Moodle. */
export function loginSession(siteUrl: string, timeoutMs = 10 * 60_000): Promise<SessionLogin> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || d?.type !== "havruta:token-result" || d.requestId !== requestId) return;
      end();
      if (d.ok && d.session && Number(d.user?.id) > 1) resolve({ siteUrl: String(d.siteUrl), user: { id: Number(d.user.id), fullname: String(d.user.fullname ?? "") }, ...(typeof d.token === "string" ? { token: d.token } : {}) });
      else reject(new ExtensionTokenError(d.error ?? "UNKNOWN"));
    };
    const end = () => { clearTimeout(timer); window.removeEventListener("message", onMsg); };
    const timer = setTimeout(() => { end(); reject(new ExtensionTokenError("TIMEOUT")); }, timeoutMs);
    window.addEventListener("message", onMsg);
    window.postMessage({ type: "MOODLE_SESSION_LOGIN", siteUrl, requestId }, location.origin);
  });
}

/** A course file, in parts and only in memory. */
export async function sessionFile(siteUrl: string, url: string, o: { maxBytes: number; signal?: AbortSignal; onProgress?: (got: number, total: number) => void; idleMs?: number }): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string; name: string }> {
  if (!(await detectExtension()) || !extensionSupportsSession()) throw noExtension();
  const { receiveFile } = await import("./extension");
  try { return await receiveFile({ type: "MOODLE_SESSION_FETCH_BINARY", siteUrl, url, interactive: interactive() }, { idleMs: interactive() ? 4 * 60_000 : 45_000, ...o }); }
  catch (e) {
    if (e instanceof ExtensionFileError && !["TOO_BIG", "NOT_A_FILE"].includes(e.code)) throw moodleError({ ok: false, error: e.code });
    throw e;
  }
}

/** "login": the university wants the student; its tab is in front now. */
export function onSessionEvent(fn: (e: { siteUrl: string; state: "login" | "done" | "failed" }) => void) {
  const onMsg = (e: MessageEvent) => { if (e.source === window && e.data?.type === "havruta:session-event") fn(e.data); };
  window.addEventListener("message", onMsg);
  return () => window.removeEventListener("message", onMsg);
}
