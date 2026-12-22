/**
 * Prerequisite graph of a degree plan: parses prerequisite expressions, places courses in layers
 * (a course sits after everything it needs) and works out what postponing a course blocks.
 * Pure logic, no network and no graph library.
 */
import { prereqCheck, type PlanCourse } from "./model";

export type EdgeKind = "and" | "or" | "co" | "manual";
export type NodeStatus = "done" | "current" | "open" | "locked";
export interface GNode { code: string; name: string; status: NodeStatus; layer: number; row: number }
export interface GEdge { from: string; to: string; kind: EdgeKind }
/** A prerequisite that belongs to another degree: not drawn, but it still counts. */
export interface Elsewhere { to: string; code: string; name: string; degree: string; done: boolean }
export interface Graph { nodes: GNode[]; edges: GEdge[]; layers: number; elsewhere: Elsewhere[] }

type Expr = { code: string } | { op: "and" | "or"; kids: Expr[] };

/** "(A ו-B) או C" → or(and(A, B), C). Null when it mentions no course. */
export function parsePrereq(expr?: string): Expr | null {
  const toks = (expr ?? "").match(/\d{5,8}|או|ו-|\(|\)/g) ?? [];
  let i = 0;
  const wrap = (op: "and" | "or", kids: (Expr | null)[]): Expr | null => {
    const ks = kids.filter((k): k is Expr => !!k);
    return ks.length === 0 ? null : ks.length === 1 ? ks[0] : { op, kids: ks };
  };
  const atom = (): Expr | null => {
    const x = toks[i];
    if (x === "(") { i++; const v = or(); if (toks[i] === ")") i++; return v; }
    if (x !== undefined && /^\d/.test(x)) { i++; return { code: x }; }
    return null;
  };
  const and = (): Expr | null => { const ks = [atom()]; while (toks[i] === "ו-") { i++; ks.push(atom()); } return wrap("and", ks); };
  const or = (): Expr | null => { const ks = [and()]; while (toks[i] === "או") { i++; ks.push(and()); } return wrap("or", ks); };
  return or();
}

/** Codes in an expression, each with whether it is one of several alternatives. */
export function edgesOf(expr?: string): { code: string; kind: "and" | "or" }[] {
  const out = new Map<string, "and" | "or">();
  const walk = (e: Expr, alt: boolean) => {
    if ("code" in e) { if (!out.has(e.code) || !alt) out.set(e.code, alt ? "or" : "and"); return; }
    for (const k of e.kids) walk(k, alt || e.op === "or");
  };
  const root = parsePrereq(expr);
  if (root) walk(root, false);
  return [...out].map(([code, kind]) => ({ code, kind }));
}

export interface GraphInput {
  basket: PlanCourse[];
  catalog: PlanCourse[];
  has: (code: string) => boolean;
  /** Requirements the student added by hand (or for courses with no catalog data). */
  extra?: { from: string; to: string }[];
  /** Also show courses that need something in the basket. */
  dependents?: boolean;
  /** The degree a course belongs to when that isn't the one shown. Such courses are left out of the drawing; passing them still counts. */
  other?: (code: string) => string | undefined;
}
const MAX_BACK = 60, MAX_NEXT = 24;

export function buildGraph({ basket: all, catalog, has, extra = [], dependents = true, other = () => undefined }: GraphInput): Graph {
  const basket = all.filter((c) => !other(c.code)), taken = new Set(all.map((c) => c.code)), elsewhere: Elsewhere[] = [];
  const by = new Map<string, PlanCourse>(); for (const c of [...catalog, ...all]) by.set(c.code, c);
  const current = new Set(basket.map((c) => c.code));
  const codes = new Set<string>(), edges = new Map<string, GEdge>();
  /** True when the needed course is drawn too, so its own requirements are worth following. */
  const addEdge = (from: string, to: string, kind: EdgeKind) => {
    const k = `${from}>${to}`, degree = other(from);
    if (degree) { if (!elsewhere.some((x) => x.to === to && x.code === from)) elsewhere.push({ to, code: from, name: by.get(from)?.name ?? from, degree, done: has(from) }); return false; }
    if (from !== to && !edges.has(k)) edges.set(k, { from, to, kind });
    return true;
  };
  const extraTo = new Map<string, string[]>(); for (const e of extra) extraTo.set(e.to, [...(extraTo.get(e.to) ?? []), e.from]);

  // Backwards from the basket: everything it needs, and what those need, up to a sane size.
  const queue = [...current];
  while (queue.length && codes.size < MAX_BACK) {
    const code = queue.shift()!;
    if (codes.has(code)) continue;
    codes.add(code);
    if (!current.has(code) && has(code)) continue; // already passed: no need to dig further
    for (const e of edgesOf(by.get(code)?.prereq)) if (addEdge(e.code, code, e.kind)) queue.push(e.code);
    for (const f of extraTo.get(code) ?? []) if (addEdge(f, code, "manual")) queue.push(f);
  }
  // Forwards: courses that need something taken now.
  const openIf = (code: string, ok: (c: string) => boolean) => prereqCheck(by.get(code)?.prereq, ok).ok && (extraTo.get(code) ?? []).every(ok);
  if (dependents) {
    let n = 0;
    for (const c of catalog) {
      if (codes.has(c.code) || n >= MAX_NEXT || other(c.code)) continue;
      const need = edgesOf(c.prereq).filter((e) => current.has(e.code));
      const man = (extraTo.get(c.code) ?? []).filter((f) => current.has(f));
      if (!need.length && !man.length) continue;
      n++; codes.add(c.code);
      for (const e of need) addEdge(e.code, c.code, e.kind);
      for (const f of man) addEdge(f, c.code, "manual");
    }
  }

  const es = [...edges.values()].filter((e) => codes.has(e.from) && codes.has(e.to));
  const preds = new Map<string, string[]>(); for (const e of es) preds.set(e.to, [...(preds.get(e.to) ?? []), e.from]);
  const layer = new Map<string, number>(), visiting = new Set<string>();
  const depth = (c: string): number => {
    const l = layer.get(c); if (l !== undefined) return l;
    if (visiting.has(c)) return 0; // a cycle in the data: don't loop
    visiting.add(c);
    const v = Math.max(-1, ...(preds.get(c) ?? []).map(depth)) + 1;
    visiting.delete(c); layer.set(c, v); return v;
  };
  for (const c of codes) depth(c);

  const status = (code: string): NodeStatus => has(code) ? "done" : current.has(code) ? "current" : openIf(code, (c) => has(c) || taken.has(c)) ? "open" : "locked";
  const L = Math.max(0, ...layer.values()) + 1;
  const columns = Array.from({ length: L }, (_, i) => [...codes].filter((c) => layer.get(c) === i));
  const row = new Map<string, number>();
  columns.forEach((col, i) => {
    // Order by the average row of what each course needs: fewer crossing lines.
    const key = (c: string) => { const ps = (preds.get(c) ?? []).map((p) => row.get(p) ?? 0); return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : i ? 1e6 : 0; };
    col.sort((a, b) => key(a) - key(b) || a.localeCompare(b)).forEach((c, r) => row.set(c, r));
  });
  const nodes = [...codes].map((code): GNode => ({ code, name: by.get(code)?.name ?? code, status: status(code), layer: layer.get(code)!, row: row.get(code)! }));
  return { nodes, edges: es, layers: L, elsewhere: elsewhere.filter((x) => codes.has(x.to)) };
}

/** Courses that become impossible next semester if `postponed` (taken now) isn't passed. */
export function blockedBy(postponed: string, { basket, catalog, has, extra = [] }: GraphInput): PlanCourse[] {
  const current = new Set(basket.map((c) => c.code));
  const all = (c: string) => has(c) || current.has(c);
  const without = (c: string) => c !== postponed && all(c);
  const extraOk = (code: string, ok: (c: string) => boolean) => extra.filter((e) => e.to === code).every((e) => ok(e.from));
  const by = new Map(catalog.map((c) => [c.code, c]));
  for (const e of extra) if (!by.has(e.to)) { const b = basket.find((c) => c.code === e.to); by.set(e.to, b ?? { code: e.to, name: e.to, groups: [] }); }
  return [...by.values()].filter((c) => !has(c.code) && !current.has(c.code)
    && (edgesOf(c.prereq).some((e) => e.code === postponed) || extra.some((e) => e.to === c.code && e.from === postponed))
    && prereqCheck(c.prereq, all).ok && extraOk(c.code, all)
    && !(prereqCheck(c.prereq, without).ok && extraOk(c.code, without)));
}
