/**
 * The degree tree laid out by semesters: each column is a semester the student studied, then what is planned, then what
 * opens next. Built from the student's own courses; the lines come from the institution's prerequisites where they are
 * published, and from what the student added. Pure logic; DegreeTree draws it.
 */
import { edgesOf, type Elsewhere, type GEdge, type GNode, type Graph } from "../schedule/prereqGraph";
import { prereqCheck, type PlanCourse } from "../schedule/model";

export type OwnStatus = "done" | "current" | "planned" | "failed";
/** `code`: the course number as the catalog writes it, or the course's id when it has none. */
export interface Own { code: string; name: string; semester: string; status: OwnStatus }
export const PLANNED = "~planned", NEXT = "~next", UNKNOWN = "~unknown";

const rank = (s: string) => (s ? Number(s.slice(0, 4)) * 3 + "ABS".indexOf(s[4]) : Infinity);
const digits = (s: string) => s.replace(/\D/g, "");

/** A course taken twice shows once: passed if it was ever passed, else its latest time. */
export function uniqueOwn(list: Own[]): Own[] {
  const out = new Map<string, Own>();
  for (const o of list) {
    const had = out.get(o.code);
    if (!had || (had.status !== "done" && (o.status === "done" || rank(o.semester) >= rank(had.semester)))) out.set(o.code, o);
  }
  return [...out.values()];
}

/** What the student can take after this semester, the closest to their studies first. */
export function opensNext(own: Own[], catalog: PlanCourse[], extra: { from: string; to: string }[], limit = 14): PlanCourse[] {
  const mine = new Set(own.map((o) => o.code)), ok = (c: string) => own.some((o) => o.code === c && o.status !== "failed");
  const fields = new Map<string, number>();
  for (const o of own) { const f = digits(o.code).slice(0, 4); if (f.length === 4) fields.set(f, (fields.get(f) ?? 0) + 1); }
  const now = new Set(own.filter((o) => o.status !== "done").map((o) => o.code));
  return catalog.flatMap((c) => {
    if (mine.has(c.code)) return [];
    const need = edgesOf(c.prereq).map((e) => e.code), byHand = extra.filter((e) => e.to === c.code).map((e) => e.from);
    const known = [...need, ...byHand].filter((x) => mine.has(x));
    if (!known.length || !prereqCheck(c.prereq, ok).ok || !byHand.every(ok)) return [];
    return [{ c, score: (fields.get(digits(c.code).slice(0, 4)) ?? 0) * 3 + known.filter((x) => now.has(x)).length * 4 + known.length }];
  }).sort((a, b) => b.score - a.score || a.c.code.localeCompare(b.c.code)).slice(0, limit).map((x) => x.c);
}

export interface SemesterGraph extends Graph { /** One heading for each column. */ heads: string[] }
export function semesterGraph({ own: all, catalog, extra = [], other = () => undefined }: {
  own: Own[]; catalog: PlanCourse[]; extra?: { from: string; to: string }[];
  /** The degree a course belongs to when that isn't the one shown. */
  other?: (code: string) => string | undefined;
}): SemesterGraph {
  const own = all.filter((o) => !other(o.code)), by = new Map(catalog.map((c) => [c.code, c]));
  const next = opensNext(all, catalog, extra).filter((c) => !other(c.code));
  const key = (o: Own) => (o.status === "planned" ? PLANNED : o.semester || UNKNOWN);
  const heads = [...new Set(own.map(key))].sort((a, b) => order(a) - order(b) || rank(a) - rank(b));
  if (next.length) heads.push(NEXT);
  const layerOf = new Map(heads.map((h, i) => [h, i]));
  const place = new Map<string, { name: string; layer: number; status: GNode["status"] }>();
  for (const o of own) place.set(o.code, { name: o.name, layer: layerOf.get(key(o))!, status: o.status === "done" ? "done" : o.status === "failed" ? "open" : "current" });
  for (const c of next) place.set(c.code, { name: c.name, layer: layerOf.get(NEXT)!, status: "open" });

  const edges = new Map<string, GEdge>(), elsewhere: Elsewhere[] = [];
  for (const to of place.keys()) {
    for (const e of [...edgesOf(by.get(to)?.prereq), ...extra.filter((x) => x.to === to).map((x) => ({ code: x.from, kind: "manual" as const }))]) {
      const degree = other(e.code), theirs = degree && all.find((o) => o.code === e.code);
      if (theirs) { elsewhere.push({ to, code: e.code, name: theirs.name, degree, done: theirs.status === "done" }); continue; }
      if (e.code !== to && place.has(e.code) && place.get(e.code)!.layer < place.get(to)!.layer) edges.set(`${e.code}>${to}`, { from: e.code, to, kind: e.kind });
    }
  }
  // Inside a column: near what each course needs, so fewer lines cross.
  const row = new Map<string, number>(), es = [...edges.values()];
  heads.forEach((_, i) => {
    const at = (c: string) => { const p = es.filter((e) => e.to === c).map((e) => row.get(e.from) ?? 0); return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 1e6; };
    [...place].filter(([, p]) => p.layer === i).map(([c]) => c).sort((a, b) => at(a) - at(b) || place.get(a)!.name.localeCompare(place.get(b)!.name)).forEach((c, r) => row.set(c, r));
  });
  return { heads, layers: heads.length || 1, edges: es, elsewhere, nodes: [...place].map(([code, p]) => ({ code, name: p.name, status: p.status, layer: p.layer, row: row.get(code)! })) };
}
/** Courses with no known semester come first: almost always they are from the past. */
const order = (h: string) => (h === UNKNOWN ? -1 : h === PLANNED ? 1 : h === NEXT ? 2 : 0);
