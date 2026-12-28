/** What goes on right now, for the student's other devices: the focus timer, the page of a PDF, and where they were. Runs with the sync (run.ts). */
import { courseName } from "../courses/prefs";
import { db } from "../db/db";
import i18n from "../i18n";
import { onLeft } from "../pdf-studio/lastPage";
import { getRun, onFocus, takeRun, type FocusRun } from "../planner/focusRun";
import { fromUrl } from "../components/hooks";
import { getMeta, setMeta, type Me } from "./device";
import { compareHlc, unpackHlc } from "./hlc";
import { liveRecs, putLive } from "./local";
import type { Rec } from "./merge";
import { liveSoon } from "./run";

/* ---------- The focus timer ---------- */

export interface Timer { status: "idle" | "running" | "paused"; mode: "focus" | "shortBreak" | "longBreak"; startedAt?: number; endsAt?: number; remainingMs?: number; courseId?: string; blockId?: string; workMin?: number; restMin?: number }
export const toTimer = (r: FocusRun | null): Timer => r
  ? { status: r.endsAt ? "running" : "paused", mode: r.phase === "work" ? "focus" : r.restMin >= 15 ? "longBreak" : "shortBreak", startedAt: r.startedAt, ...(r.endsAt ? { endsAt: r.endsAt } : { remainingMs: r.left }), courseId: r.courseId, blockId: r.blockId, workMin: r.workMin, restMin: r.restMin }
  : { status: "idle", mode: "focus" };
/** Where that timer stands now: nobody says when a phase ends, everyone counts from the same end. */
export function toRun(v: Timer, now: number): FocusRun | null {
  const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x), day = 86_400_000;
  if (v.status === "idle" || !num(v.workMin) || !num(v.restMin) || !num(v.startedAt) || !(v.workMin > 0)) return null;
  const base = { workMin: v.workMin, restMin: v.restMin, startedAt: v.startedAt, courseId: typeof v.courseId === "string" ? v.courseId : undefined, blockId: typeof v.blockId === "string" ? v.blockId : undefined }, phase = v.mode === "focus" ? "work" as const : "rest" as const;
  if (v.status === "paused") return num(v.remainingMs) && v.remainingMs > 0 && v.remainingMs < day ? { ...base, phase, endsAt: null, left: v.remainingMs } : null;
  if (!num(v.endsAt) || v.endsAt - now > day) return null;
  if (v.endsAt > now) return { ...base, phase, endsAt: v.endsAt, left: 0 };
  const rest = v.endsAt + v.restMin * 60_000; return phase === "work" && rest > now ? { ...base, phase: "rest", endsAt: rest, startedAt: v.endsAt, left: 0 } : null;
}
/** Another device started, paused or stopped it. */
export async function applyTimer(me: string, now = Date.now()) {
  const r = (await liveRecs(db)).timer; if (!r || r.hlc === (await getMeta("timerSeen", ""))) return;
  await setMeta("timerSeen", r.hlc); if (unpackHlc(r.hlc).dev === me) return;
  const next = toRun(r.v as Timer, now); if (JSON.stringify(next) !== JSON.stringify(getRun())) takeRun(next);
}

/* ---------- The page of a PDF ---------- */

export interface PdfAt { page: number; deviceName: string; at: number }
/** The page another device was on since this one last had the file open. Once: after that this device's own page counts. */
export async function pdfElsewhere(id: string, me?: string): Promise<PdfAt | null> {
  me ??= await getMeta("deviceId", ""); const r = (await liveRecs(db))[`pdf:${id}`], v = r?.v as PdfAt | undefined;
  if (!r || !v || unpackHlc(r.hlc).dev === me || !Number.isInteger(v.page) || v.page < 0) return null;
  const seen = await getMeta<Record<string, string>>("pdfSeen", {}); if (seen[id] === r.hlc) return null;
  await setMeta("pdfSeen", Object.fromEntries([...Object.entries(seen).filter(([k]) => k !== id), [id, r.hlc]].slice(-200))); return v;
}

/* ---------- Where they were ---------- */

export interface Activity { route: string; title: string; courseId?: string; noteId?: string; deviceName: string; at: number }
/** Only places that mean something on another device, and never the staff's, the administration's or anything official. */
export async function placeOf(hash: string): Promise<Pick<Activity, "route" | "title" | "courseId" | "noteId"> | null> {
  const [path] = hash.replace(/^#\/?/, "").split("?"), [page, a, b] = path.split("/");
  if (page === "course" && a) { const c = await db.courses.get(fromUrl(a)); return c && c.role !== "staff" ? { route: `#/course/${a}`, title: courseName(c), courseId: c.id } : null; }
  if ((page === "notebooks" && b) || (page === "pdf" && a === "f" && b)) {
    const id = fromUrl(b), n = page === "pdf" ? undefined : await db.notes.get(id), f = n ? undefined : await db.myFiles.get(id);
    return n && !n.deleted ? { route: `#/${path}`, title: n.title, courseId: n.courseId, noteId: id } : f ? { route: `#/${path}`, title: f.name.replace(/\.pdf$/i, ""), courseId: f.courseId } : null;
  }
  if (page === "focus" || page === "cards") return { route: `#/${page}`, title: i18n.t(`nav.${page}`) };
  return null;
}
/** What another device did after this one's last place, if it can be opened here. */
export async function elsewhere(now = Date.now()): Promise<(Activity & { hlc: string }) | null> {
  const me = await getMeta("deviceId", ""), all = Object.entries(await liveRecs(db)).filter(([id, r]) => id.startsWith("activity:") && r.v) as [string, Rec][], m = await getMeta<{ devices: Record<string, { revokedAt?: number; leftAt?: number }> } | null>("manifest", null);
  const mine = all.find(([id]) => id === `activity:${me}`)?.[1], last = all.filter(([id]) => { const d = m?.devices[id.slice(9)]; return id !== `activity:${me}` && !d?.revokedAt; }).map(([, r]) => r).sort((a, b) => compareHlc(b.hlc, a.hlc))[0], v = last?.v as Activity | undefined;
  if (!last || !v || now - v.at > 86_400_000 || (mine && compareHlc(mine.hlc, last.hlc) > 0) || (await getMeta("resumeSeen", "")) === last.hlc || !/^#\/(course|notebooks|pdf|focus|cards)(\/|$)/.test(v.route)) return null;
  const there = v.noteId ? await db.notes.get(v.noteId).then((n) => n && !n.deleted) : v.route.startsWith("#/course/") ? await db.courses.get(v.courseId ?? "") : true;
  return there ? { ...v, hlc: last.hlc } : null;
}
export const seenElsewhere = (hlc: string) => setMeta("resumeSeen", hlc);

/* ---------- Listening ---------- */

const STAY = 15_000, PAGE = 2000;
export function startLive(me: Me): () => void {
  let up = true, stay: ReturnType<typeof setTimeout> | undefined, was = ""; const pages = new Map<string, { page: number; timer: ReturnType<typeof setTimeout> }>(), name = async () => (await db.syncMeta.get("deviceName"))?.value as string | undefined ?? me.name;
  const put = async (id: string, v: unknown, soon: number) => { if (!up) return; await putLive(db, id, v, me.id, Date.now()); liveSoon(soon); };
  const sendPage = async (id: string, soon = 300) => { const p = pages.get(id); if (!p) return; pages.delete(id); clearTimeout(p.timer); await put(`pdf:${id}`, { page: p.page, deviceName: await name(), at: Date.now() } satisfies PdfAt, soon); };
  const place = async () => { clearTimeout(stay); const h = location.hash; if (!up || h === was) return; const p = await placeOf(h).catch(() => null); if (!p || !up) return; was = h; await put(`activity:${me.id}`, { ...p, deviceName: await name(), at: Date.now() } satisfies Activity, 1000); };
  const moved = () => { clearTimeout(stay); stay = setTimeout(() => void place(), STAY); };
  const hide = () => { if (document.visibilityState === "visible") return; for (const id of [...pages.keys()]) void sendPage(id, 0); void place(); };
  onFocus((r) => void put("timer", toTimer(r), 300));
  onLeft((id, page) => { clearTimeout(pages.get(id)?.timer); pages.set(id, { page, timer: setTimeout(() => void sendPage(id), PAGE) }); });
  addEventListener("hashchange", moved); document.addEventListener("visibilitychange", hide); moved(); void applyTimer(me.id);
  return () => { up = false; clearTimeout(stay); for (const p of pages.values()) clearTimeout(p.timer); onFocus(); onLeft(); removeEventListener("hashchange", moved); document.removeEventListener("visibilitychange", hide); };
}
