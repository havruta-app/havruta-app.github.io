/**
 * The reserve-duty (miluim) dossier: periods of service, what they touched, and what to do about it.
 * Kept only on this device, sealed with the vault key, and left out of every backup, sync and share.
 */
import { db, getKV, setKV, classInWeek, type ClassSlot, type Course, type PlannerItem } from "../db/db";
import { vault } from "../crypto/vault";
import { getOverrides, setOverride, type DueItem } from "../reminders";

export interface Period { id: string; from: string; to: string; note?: string } // YYYY-MM-DD, both included
export interface Dossier { periods: Period[]; buffer: number; moedC: string[]; binary: string[] }
export const EMPTY: Dossier = { periods: [], buffer: 7, moedC: [], binary: [] };
/** The "miluim." prefix is device-only (see isDeviceLocalKey). */
export const DOSSIER_KEY = "miluim.dossier";

export async function loadDossier(): Promise<Dossier> {
  const s = await getKV<Parameters<typeof vault.openJSON>[0] | null>(DOSSIER_KEY, null);
  const d = s ? await vault.openJSON<Dossier>(s) : null;
  // Sealed with another key (a restored vault): say so. Showing it as empty would let the next edit erase it.
  if (s && !d) throw new Error("UNREADABLE");
  return { ...EMPTY, ...d };
}
export async function saveDossier(d: Dossier) { await setKV(DOSSIER_KEY, await vault.sealJSON(d)); }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Local midnight; noon arithmetic elsewhere keeps daylight-saving changes from skipping a day. */
export const dayStart = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = dayStart(s); d.setHours(12); d.setDate(d.getDate() + n); return iso(d); };
export const validPeriod = (p: Pick<Period, "from" | "to">) => /^\d{4}-\d\d-\d\d$/.test(p.from) && /^\d{4}-\d\d-\d\d$/.test(p.to) && p.from <= p.to && daysOf(p) <= 366;
export const daysOf = (p: Pick<Period, "from" | "to">) => Math.round((dayStart(p.to).getTime() - dayStart(p.from).getTime()) / 86_400_000) + 1;
/** Service days, overlapping periods counted once. */
export function serviceDays(periods: Period[]): number {
  const days = new Set<string>();
  for (const p of periods) if (validPeriod(p)) for (let d = p.from; d <= p.to; d = addDays(d, 1)) days.add(d);
  return days.size;
}

export interface Missed { id: string; date: string; slot: ClassSlot }
export interface Impact { missed: Missed[]; tasks: DueItem[]; exams: DueItem[] }

const isExam = (i: DueItem) => i.personal?.kind === "exam" || i.kind === "personal-exam";
/** Exams, quizzes and deadlines from the first day until `buffer` days after the return; lessons only during the service. */
export function impact(d: Pick<Dossier, "periods" | "buffer">, classes: ClassSlot[], items: DueItem[]): Impact {
  const missed = new Map<string, Missed>(), hit = new Map<string, DueItem>();
  for (const p of d.periods.filter(validPeriod)) {
    for (let day = p.from; day <= p.to; day = addDays(day, 1)) {
      const date = dayStart(day);
      for (const c of classes) if (!c.deleted && c.day === date.getDay() && classInWeek(c, date)) missed.set(`${c.id}:${day}`, { id: `${c.id}:${day}`, date: day, slot: c });
    }
    const from = dayStart(p.from).getTime() / 1000, to = dayStart(addDays(p.to, d.buffer + 1)).getTime() / 1000;
    for (const i of items) {
      const due = i.originalDue ?? i.due; // an extension already given doesn't take the item off the list
      if (due >= from && due < to && !["meeting", "task"].includes(i.personal?.kind ?? "")) hit.set(i.id, i);
    }
  }
  const all = [...hit.values()].sort((a, b) => a.due - b.due);
  return { missed: [...missed.values()].sort((a, b) => a.date.localeCompare(b.date) || a.slot.start.localeCompare(b.slot.start)), tasks: all.filter((i) => !isExam(i) && !i.personal?.done), exams: all.filter(isExam) };
}

/** Private extension on each item, counted from Moodle's own date. Saved as a plain extension: the reason stays in the dossier. */
export async function extendAll(items: DueItem[], days: number): Promise<number> {
  const have = await getOverrides();
  let changed = 0;
  for (const i of items) {
    const originalDue = i.originalDue ?? i.due, old = have[i.id];
    const d = new Date(originalDue * 1000); d.setDate(d.getDate() + days);
    const customDue = Math.floor(d.getTime() / 1000);
    if (old && old.customDue >= customDue) continue; // a longer extension already given stays
    await setOverride(i.id, { ...old, customDue, originalDue, reason: old?.reason ?? "extension", updatedAt: Date.now() });
    changed++;
  }
  return changed;
}

/** Missed lessons become ordinary tasks after the return, a few a day. Adding twice changes nothing. */
export async function addCatchUp(missed: Missed[], title: (m: Missed) => string, lastDay: string, now = Date.now()): Promise<number> {
  const today = iso(new Date(now)), first = lastDay >= today ? addDays(lastDay, 1) : today;
  const have = new Set((await db.plannerItems.toArray()).filter((p) => !p.deleted).map((p) => p.id));
  const queued = [...have].filter((id) => id.startsWith("catchup:")).length; // go on from where the list ends
  const fresh = missed.filter((m) => !have.has(`catchup:${m.id}`));
  await db.plannerItems.bulkPut(fresh.map((m, i): PlannerItem => {
    const d = dayStart(addDays(first, Math.floor((queued + i) / 2))); d.setHours(20, 0, 0, 0);
    return { id: `catchup:${m.id}`, kind: "task", title: title(m), courseId: m.slot.courseId, due: Math.floor(d.getTime() / 1000), allDay: true, checklist: [], status: "todo", updatedAt: now };
  }));
  return fresh.length;
}

export interface MailInput { lang: "he" | "en"; staff?: string; course: Pick<Course, "fullname" | "courseCode">; student: string; periods: Period[]; tasks: { name: string; due: number }[]; exams: { name: string; due: number }[]; ask: { extension?: boolean; moedC?: boolean; exemption?: boolean }; days?: number }
/** A polite, factual request to the staff. No unit, no place, no reason beyond the dates. */
export function staffMail(i: MailInput): { subject: string; body: string } {
  const he = i.lang === "he", loc = he ? "he-IL" : "en-GB";
  const date = (d: Date) => new Intl.DateTimeFormat(loc, { day: "numeric", month: "numeric", year: "numeric" }).format(d);
  const spans = i.periods.filter(validPeriod).map((p) => `${date(dayStart(p.from))}–${date(dayStart(p.to))}`).join(", ");
  const course = i.course.courseCode ? `${i.course.fullname} (${i.course.courseCode})` : i.course.fullname;
  const row = (x: { name: string; due: number }) => `• ${x.name} – ${date(new Date(x.due * 1000))}`;
  const asks = [
    i.ask.extension && (he ? `הארכת מועד להגשת המטלות${i.days ? ` ב-${i.days} ימים` : ""}` : `An extension for the assignments${i.days ? ` of ${i.days} days` : ""}`),
    i.ask.moedC && (he ? "אפשרות להיבחן במועד מיוחד (מועד ג׳)" : "A special exam sitting (Moed C)"),
    i.ask.exemption && (he ? "פטור מהגשת המטלות שנפלו בתקופת השירות" : "An exemption from the assignments due during the service"),
  ].filter((x): x is string => !!x);
  const future = i.periods.filter(validPeriod).every((p) => dayStart(p.to).getTime() > Date.now());
  const lines = he ? [
    i.staff ? `שלום ${i.staff},` : "שלום רב,", "",
    `שמי ${i.student || "________"}, ואני לומד/ת בקורס ${course}.`,
    future ? `יש לי שירות מילואים בתאריכים ${spans}, ולכן לא אוכל להשתתף בחלק מהלימודים.` : `שירתתי במילואים בתאריכים ${spans}, ולכן לא יכולתי להשתתף בחלק מהלימודים.`,
    ...(i.tasks.length ? ["", "מטלות שהושפעו:", ...i.tasks.map(row)] : []),
    ...(i.exams.length ? ["", "מבחנים שהושפעו:", ...i.exams.map(row)] : []),
    ...(asks.length ? ["", "אשמח לבקש, בהתאם לזכויות המשרתים במילואים:", ...asks.map((a) => `• ${a}`)] : []),
    "", "אישור השירות (טופס 3010) מצורף.", "", "תודה רבה על ההתחשבות,", i.student || "________",
  ] : [
    i.staff ? `Dear ${i.staff},` : "Hello,", "",
    `My name is ${i.student || "________"} and I am taking ${course}.`,
    future ? `I have reserve duty on ${spans}, and will not be able to take part in some of the coursework.` : `I served in the reserves on ${spans}, and could not take part in some of the coursework.`,
    ...(i.tasks.length ? ["", "Assignments affected:", ...i.tasks.map(row)] : []),
    ...(i.exams.length ? ["", "Exams affected:", ...i.exams.map(row)] : []),
    ...(asks.length ? ["", "Under the rules for students in reserve duty, I would like to ask for:", ...asks.map((a) => `• ${a}`)] : []),
    "", "The service confirmation (Form 3010) is attached.", "", "Thank you for your understanding,", i.student || "________",
  ];
  return { subject: he ? `בקשת התאמות עקב שירות מילואים – ${course}` : `Reserve duty accommodations – ${course}`, body: lines.join("\n") };
}

/** Addresses come from Moodle pages, so each is checked and encoded: nothing can add a header or another recipient. */
export function mailto(to: string[], subject: string, body: string): string {
  const ok = [...new Set(to.map((x) => x.trim()))].filter((x) => /^[^\s@<>(),;:?&]+@[^\s@<>(),;:?&]+\.[^\s@<>(),;:?&]+$/.test(x));
  return `mailto:${ok.map((x) => encodeURIComponent(x).replace(/%40/g, "@")).join(",")}?subject=${encodeURIComponent(subject.replace(/[\r\n]+/g, " "))}&body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`;
}
