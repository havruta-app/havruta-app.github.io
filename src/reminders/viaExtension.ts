/** Reminders while Havruta is closed: the extension keeps the coming ones and shows them while the browser is open. */
import { getKV, setKV } from "../db/db";
import { detectExtension, extensionOutdated, extensionVersion } from "../moodle/extension";
import { isDemo } from "../demo/mode";
import type { DueItem } from ".";

export const EXT_ON = "remind.ext"; // this device only
export const extensionReminds = async () => !isDemo() && (await detectExtension()) && !extensionOutdated(extensionVersion(), "0.10.0");

export interface ExtReminder { id: string; at: number; due: number; title: string; body: string; route: string }
type T = (k: string, o?: Record<string, unknown>) => string;
export function reminderList(items: DueItem[], offsets: number[], t: T, left: (sec: number) => string, now: number): ExtReminder[] {
  return items.flatMap((x) => (x.personal?.remindMin ? [x.personal.remindMin / 60] : offsets).map((h) => ({
    id: x.id, at: x.due * 1000 - h * 3600_000, due: x.due * 1000, title: t("remind.title", { name: x.name }),
    body: t("remind.body", { course: x.courseName, when: left(h * 3600) }), route: x.url,
  }))).filter((r) => r.at > now).sort((a, b) => a.at - b.at).slice(0, 200);
}

function ask(body: Record<string, unknown>): Promise<{ ok?: boolean; error?: string }> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const end = (r: { ok?: boolean; error?: string }) => { clearTimeout(timer); window.removeEventListener("message", on); resolve(r); };
    const on = (e: MessageEvent) => { if (e.source === window && e.data?.type === "havruta:reminders-result" && e.data.requestId === requestId) end(e.data); };
    const timer = setTimeout(() => end({ error: "TIMEOUT" }), 5000);
    window.addEventListener("message", on);
    window.postMessage({ type: "havruta:reminders", requestId, ...body }, location.origin);
  });
}

let last = "";
/** Hand over the coming reminders, when something changed. */
export async function handOver(force = false): Promise<boolean> {
  if (!(await getKV(EXT_ON, false)) || !(await extensionReminds())) return false;
  const [{ reminderSettings, timeLeftText, upcoming }, { default: i18n }] = await Promise.all([import("."), import("i18next")]);
  const s = await reminderSettings(), now = Date.now();
  const list = reminderList(await upcoming(30, now), s.offsets, (k, o) => i18n.t(k, o ?? {}) as string, (sec) => timeLeftText(sec, i18n.language), now);
  const key = JSON.stringify(list);
  if (key === last && !force) return true;
  const r = await ask({ items: list });
  if (r.ok) last = key;
  else if (r.error === "NEEDS_PERMISSION") await setKV(EXT_ON, false); // taken back in the browser's settings
  return !!r.ok;
}

/** Turning on opens the extension's own approval page; resolves with the answer given there. */
export async function turnOn(): Promise<boolean> {
  const r = await ask({ ask: true });
  const yes = r.ok || (r.error === "NEEDS_PERMISSION" && await new Promise<boolean>((resolve) => {
    const on = (e: MessageEvent) => { if (e.source === window && e.data?.type === "havruta:session-event" && typeof e.data.reminders === "boolean") { window.removeEventListener("message", on); resolve(e.data.reminders); } };
    window.addEventListener("message", on);
  }));
  if (yes) { await setKV(EXT_ON, true); await handOver(true); }
  return !!yes;
}
export async function turnOff() { last = ""; await setKV(EXT_ON, false); await ask({ off: true }); }
