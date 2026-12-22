/**
 * One shape for every catalog, whatever it came from (our collectors, a pasted table, a JSON file):
 * validated and trimmed, with prerequisites parsed. Anything from outside goes through cleanCourse.
 */
import { parsePrereq } from "./prereqGraph";
import { isIso } from "./semesterDates";
import type { Group, Lesson, PlanCourse } from "./model";

export interface CatalogCourse extends PlanCourse {
  /** The code without section or semester suffixes: the same course in any semester. */
  canonicalCode: string;
  /** Prerequisites as nested and/or groups; null when there are none. */
  requires: ReturnType<typeof parsePrereq>;
}

const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
const opt = (v: unknown, max: number) => str(v, max) || undefined;
const LIMIT = { courses: 6000, groups: 200, lessons: 30 };

function cleanLesson(raw: unknown): Lesson | null {
  const x = (raw ?? {}) as Record<string, unknown>;
  const day = Number(x.day), start = Number(x.start), end = Number(x.end);
  if (!Number.isInteger(day) || day < 0 || day > 6 || !(start >= 0) || !(end > start) || end > 1440) return null;
  const l: Lesson = { type: str(x.type, 40), day, start, end };
  const where = opt(x.where, 80), who = opt(x.who, 120);
  if (where) l.where = where;
  if (who) l.who = who;
  return l;
}

export function cleanCourse(raw: unknown): CatalogCourse | null {
  const x = (raw ?? {}) as Record<string, unknown>;
  const code = str(x.code, 24), name = str(x.name, 160);
  if (!code || !name || /[<>|,:]/.test(code)) return null;
  const groups = (Array.isArray(x.groups) ? x.groups : []).slice(0, LIMIT.groups).map((g, i): Group => {
    const y = (g ?? {}) as Record<string, unknown>;
    return { id: str(y.id, 40).replace(/[,:~]/g, "-") || String(i + 1), lessons: (Array.isArray(y.lessons) ? y.lessons : []).slice(0, LIMIT.lessons).map(cleanLesson).filter((l): l is Lesson => !!l) };
  });
  const points = Number(x.points);
  const prereq = opt(x.prereq, 2000);
  return {
    code, name, groups, prereq, canonicalCode: code.split(".")[0].replace(/-\d{1,2}$/, ""), requires: parsePrereq(prereq),
    points: points > 0 && points < 100 ? points : undefined, examA: opt(x.examA, 20), examB: opt(x.examB, 20),
    faculty: opt(x.faculty, 120), staff: opt(x.staff, 200), syllabus: opt(x.syllabus, 700),
    ...(isIso(x.startDate) ? { startDate: x.startDate } : {}), ...(isIso(x.endDate) ? { endDate: x.endDate } : {}),
  };
}

export function cleanCatalog(raw: unknown): CatalogCourse[] {
  const file = (Array.isArray(raw) ? { courses: raw } : raw ?? {}) as { courses?: unknown[]; semesterStartDate?: unknown; semesterEndDate?: unknown };
  const all = { ...(isIso(file.semesterStartDate) ? { startDate: file.semesterStartDate } : {}), ...(isIso(file.semesterEndDate) ? { endDate: file.semesterEndDate } : {}) };
  return Array.isArray(file.courses) ? file.courses.slice(0, LIMIT.courses).map(cleanCourse).filter((c): c is CatalogCourse => !!c).map((c) => ({ ...all, ...c })) : [];
}

/* ---------- Pasted table ---------- */
const DAY_WORDS: [RegExp, number][] = [[/^(א|ראשון|sun)/i, 0], [/^(ב|שני|mon)/i, 1], [/^(ג|שלישי|tue)/i, 2], [/^(ד|רביעי|wed)/i, 3], [/^(ה|חמישי|thu)/i, 4], [/^(ו|שישי|fri)/i, 5]];
export function dayOf(s: string): number | null {
  const v = s.replace(/^יום\s+/, "").replace(/['׳]/g, "").trim();
  return DAY_WORDS.find(([re]) => re.test(v))?.[1] ?? null;
}
function timeRange(s: string): [number, number] | null {
  const m = /(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})/.exec(s);
  if (!m) return null;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return a === b ? null : a < b ? [a, b] : [b, a]; // right-to-left tables often paste as "12:30-10:30"
}

/**
 * Rows copied from a spreadsheet or a course guide, one lesson per line:
 * code, name, group, type, day, hours, [room], [lecturer], [Moed A], [Moed B] — split by tabs, ";" or "|".
 */
/** One comma-separated line, with "quoted, cells" and doubled quotes. */
function csvCells(line: string): string[] {
  const out: string[] = [""];
  for (let i = 0, q = false; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { out[out.length - 1] += '"'; i++; } else if (q || !out[out.length - 1].trim()) q = !q; else out[out.length - 1] += ch; }
    else if (ch === "," && !q) out.push("");
    else out[out.length - 1] += ch;
  }
  return out;
}
export function parseTable(text: string): { courses: CatalogCourse[]; skipped: number } {
  const by = new Map<string, { code: string; name: string; examA?: string; examB?: string; groups: Map<string, unknown[]> }>();
  let skipped = 0;
  for (const line of text.slice(0, 400_000).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const f = (/[\t;|]/.test(line) ? line.split(/\t|;|\|/) : csvCells(line)).map((x) => x.trim());
    const day = dayOf(f[4] ?? ""), t = timeRange(f[5] ?? "");
    if (!/\d/.test(f[0] ?? "") || !f[1] || day === null || !t) { skipped++; continue; }
    const c = by.get(f[0]) ?? { code: f[0], name: f[1], groups: new Map<string, unknown[]>() };
    c.examA ||= f[8] || undefined; c.examB ||= f[9] || undefined;
    const g = f[2] || "1";
    c.groups.set(g, [...(c.groups.get(g) ?? []), { type: f[3], day, start: t[0], end: t[1], where: f[6], who: f[7] }]);
    by.set(f[0], c);
  }
  return { courses: cleanCatalog([...by.values()].map((c) => ({ ...c, groups: [...c.groups].map(([id, lessons]) => ({ id, lessons })) }))), skipped };
}

/** A JSON file or a pasted table, whichever it is. */
export function parseCatalogText(text: string): { courses: CatalogCourse[]; skipped: number } {
  const s = text.trim();
  if (/^[[{]/.test(s)) { try { return { courses: cleanCatalog(JSON.parse(s)), skipped: 0 }; } catch { return { courses: [], skipped: 1 }; } }
  return parseTable(s);
}

/* ---------- Which institutions have automatic data ---------- */
export type CatalogStatus = "live" | "community" | "manual-import";
export interface CatalogEntry { id: string; status: CatalogStatus; lastUpdated?: string; semesters?: { id: string; courseCount: number; semesterStartDate?: string; semesterEndDate?: string }[] }
/** `community`: collected with an open project's code. `manual-import`: no public data we may read, so paste or load a file. */
export const REGISTRY: CatalogEntry[] = [
  { id: "technion", status: "community" }, { id: "tau", status: "community" }, { id: "bgu", status: "live" },
  { id: "haifa", status: "live" }, { id: "huji", status: "live" }, { id: "mta", status: "live" }, { id: "braude", status: "live" }, { id: "yvc", status: "live" }, { id: "openu", status: "live" }, { id: "afeka", status: "live" }, { id: "colman", status: "live" }, { id: "runi", status: "live" }, { id: "ono", status: "live" },
  ...["biu", "hit", "sce"].map((id): CatalogEntry => ({ id, status: "manual-import" })),
];
/** The registry with dates and counts from the published index (data/catalogs/index.json), where present. */
export function withIndex(raw: unknown): CatalogEntry[] {
  const list = (raw as { institutions?: CatalogEntry[] } | null)?.institutions;
  const by = new Map((Array.isArray(list) ? list : []).map((e) => [e.id, e]));
  return REGISTRY.map((r) => {
    const e = by.get(r.id);
    return e ? { ...r, lastUpdated: /^\d{4}-\d\d-\d\d$/.test(e.lastUpdated ?? "") ? e.lastUpdated : undefined, semesters: Array.isArray(e.semesters) ? e.semesters : undefined } : r;
  });
}
