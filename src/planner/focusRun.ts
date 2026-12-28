/**
 * The running focus timer, kept outside the focus page so it keeps going while you move around the app
 * (and across a reload): the sidebar shows a small live countdown. One timer per browser, in localStorage;
 * other tabs follow through the storage event. Phase changes are decided from end times, never by counting
 * ticks, so a throttled background tab stays correct.
 */
import { useSyncExternalStore } from "react";
import { db } from "../db/db";
import { track } from "../usageLazy";

export type Phase = "work" | "rest";
export interface FocusRun { phase: Phase; endsAt: number | null; left: number; workMin: number; restMin: number; startedAt: number; courseId?: string; blockId?: string }

const KEY = "havruta.focus.run";
export const MUTE_KEY = "havruta.focus.muted";
type Say = (key: string, o?: Record<string, unknown>) => string;

let run: FocusRun | null = read();
let say: Say = (k) => k;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function read(): FocusRun | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "null") as FocusRun | null;
    return r && (r.phase === "work" || r.phase === "rest") && r.workMin > 0 ? r : null;
  } catch { return null; }
}
function emit() { for (const f of subs) f(); }
function save(next: FocusRun | null) {
  run = next;
  try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* private mode: in memory only */ }
  schedule();
  emit();
}
/** The other devices hear only what the student did: when a phase ends each of them knows by itself (sync/live.ts). */
let tell: ((r: FocusRun | null) => void) | undefined;
export const onFocus = (f?: typeof tell) => { tell = f; };
const did = (next: FocusRun | null) => { save(next); tell?.(next); };
/** The timer as another device left it. */
export const takeRun = save;
function schedule() {
  clearInterval(timer);
  timer = undefined;
  if (run?.endsAt) timer = setInterval(() => { tick(); emit(); }, 500);
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => { if (e.key === KEY) { run = read(); schedule(); emit(); } });
  schedule();
}

export const getRun = () => run;
export const msLeft = (r: FocusRun | null = run, now = Date.now()) => (r ? (r.endsAt ? Math.max(0, r.endsAt - now) : r.left) : 0);
export const mmss = (ms: number) => `${String(Math.floor(ms / 60_000)).padStart(2, "0")}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
/** Gives the store words for its notifications (called once by the app). */
export const setFocusWords = (fn: Say) => { say = fn; };

async function logMinutes(r: FocusRun, minutes: number) {
  if (minutes < 1) return;
  await db.studySessions.put({ id: `focus-${r.startedAt}`, start: r.startedAt, minutes: Math.round(minutes), courseId: r.courseId || undefined, blockId: r.blockId, updatedAt: Date.now() });
}

/** A short soft chime, made with Web Audio (no sound file to download). */
function chime() {
  if (localStorage.getItem(MUTE_KEY) === "1") return;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
    g.connect(ctx.destination);
    for (const [f, at] of [[880, 0], [660, 0.25]] as const) {
      const o = ctx.createOscillator();
      o.type = "sine"; o.frequency.value = f; o.connect(g);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.9);
    }
    setTimeout(() => void ctx.close(), 1500);
  } catch { /* no audio: the visual cue still shows */ }
}
async function notify(title: string, body: string) {
  if (!document.hidden || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try { (await navigator.serviceWorker?.ready)?.showNotification(title, { body, tag: "havruta-focus", icon: "./icon-192.png" }); }
  catch { new Notification(title, { body }); }
}

/** Moves to the break, or ends after it. Exported for tests. */
export function tick(now = Date.now()) {
  const r = run;
  if (!r?.endsAt || now < r.endsAt) return;
  chime(); const from = now - r.endsAt < 5000 ? r.endsAt : now; // the same moment on every device
  if (r.phase === "work") {
    void logMinutes(r, r.workMin);
    if (typeof document !== "undefined" && document.visibilityState === "visible") void import("../components/fx").then((m) => m.confetti({ count: 90 }));
    void notify(say("focus.breakTitle"), say("focus.breakBody", { count: r.restMin }));
    save({ ...r, phase: "rest", endsAt: from + r.restMin * 60_000, left: 0, startedAt: from });
  } else {
    void notify(say("focus.backTitle"), say("focus.backBody"));
    save(null);
  }
}

export function startFocus(o: { workMin: number; restMin: number; courseId?: string; blockId?: string }, now = Date.now()) {
  track("focus-start");
  did({ phase: "work", endsAt: now + o.workMin * 60_000, left: 0, workMin: o.workMin, restMin: o.restMin, startedAt: now, courseId: o.courseId, blockId: o.blockId });
}
export function pauseFocus(now = Date.now()) { if (run?.endsAt) did({ ...run, endsAt: null, left: run.endsAt - now }); }
export function resumeFocus(now = Date.now()) { if (run && !run.endsAt) did({ ...run, endsAt: now + run.left }); }
export async function stopFocus(now = Date.now()) {
  const r = run;
  if (r?.phase === "work") await logMinutes(r, (r.workMin * 60_000 - msLeft(r, now)) / 60_000);
  did(null);
}
export function setFocusCourse(courseId: string) { if (run) did({ ...run, courseId: courseId || undefined }); }

/** Re-renders twice a second while a timer runs. */
export function useFocusRun(): { run: FocusRun | null; left: number } {
  const snap = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => (run ? `${run.phase}:${run.endsAt}:${Math.floor(msLeft() / 1000)}` : ""));
  void snap;
  return { run, left: msLeft() };
}
