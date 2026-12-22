/**
 * Trying out a grade curve on a list of numbers. Works on plain values without names or ids; the caller keeps
 * them in memory only and nothing here stores or sends anything.
 */
import { summarize } from "./stats";

export type Curve =
  | { kind: "none" } | { kind: "add"; c: number } | { kind: "mul"; k: number }
  | { kind: "sqrt"; a: number; b: number } | { kind: "linear"; lo: number; hi: number } | { kind: "expr"; src: string };
export interface FactorOpts { cap: boolean; round: boolean; pass: number; /** Grades from here up to the pass mark become the pass mark. */ bumpFrom: number | null }
export const DEFAULT_OPTS: FactorOpts = { cap: true, round: true, pass: 55, bumpFrom: null };

/* ---------- a small safe calculator: numbers, x, + - * / ^, parentheses and a few functions. No eval. ---------- */
type Fn = (x: number) => number;
const FUNCS: Record<string, { n: [number, number]; f: (...a: number[]) => number }> = {
  sqrt: { n: [1, 1], f: Math.sqrt }, abs: { n: [1, 1], f: Math.abs }, round: { n: [1, 1], f: Math.round }, floor: { n: [1, 1], f: Math.floor }, ceil: { n: [1, 1], f: Math.ceil },
  ln: { n: [1, 1], f: Math.log }, exp: { n: [1, 1], f: Math.exp }, pow: { n: [2, 2], f: Math.pow }, min: { n: [1, 10], f: Math.min }, max: { n: [1, 10], f: Math.max },
};
const tidy = (s: string) => s.toLowerCase().replace(/[−–]/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
/** Compiles an expression in x; throws "EXPR" when it is not one. */
export function compileExpr(src: string): Fn {
  if (src.length > 200) throw new Error("EXPR");
  const toks = tidy(src).match(/\d+(?:\.\d+)?|\.\d+|[a-z]+|\*\*|[-+*/^(),]|\S/g) ?? [];
  let i = 0, depth = 0;
  const bad = (): never => { throw new Error("EXPR"); };
  const eat = (t: string) => (toks[i] === t ? (i++, true) : false);
  const sum = (): Fn => {
    if (++depth > 40) bad();
    let l = prod();
    for (;;) { if (eat("+")) { const a = l, b = prod(); l = (x) => a(x) + b(x); } else if (eat("-")) { const a = l, b = prod(); l = (x) => a(x) - b(x); } else { depth--; return l; } }
  };
  const prod = (): Fn => {
    let l = unary();
    for (;;) { if (eat("*")) { const a = l, b = unary(); l = (x) => a(x) * b(x); } else if (eat("/")) { const a = l, b = unary(); l = (x) => a(x) / b(x); } else return l; }
  };
  const unary = (): Fn => { if (++depth > 40) bad(); let r: Fn; if (eat("-")) { const a = unary(); r = (x) => -a(x); } else if (eat("+")) r = unary(); else r = power(); depth--; return r; };
  const power = (): Fn => { const a = atom(); if (eat("^") || eat("**")) { const b = unary(); return (x) => Math.pow(a(x), b(x)); } return a; };
  const atom = (): Fn => {
    const t = toks[i++];
    if (t === undefined) return bad();
    if (/^[\d.]/.test(t)) { const v = Number(t); return () => v; }
    if (t === "x") return (x) => x;
    if (t === "(") { const e = sum(); if (!eat(")")) bad(); return e; }
    const fn = Object.hasOwn(FUNCS, t) ? FUNCS[t] : undefined;
    if (!fn || !eat("(")) return bad();
    const args = [sum()];
    while (eat(",")) args.push(sum());
    if (!eat(")") || args.length < fn.n[0] || args.length > fn.n[1]) bad();
    return (x) => fn.f(...args.map((a) => a(x)));
  };
  const out = sum();
  if (i !== toks.length) bad();
  return out;
}

export function curveFn(c: Curve, values: number[]): Fn {
  switch (c.kind) {
    case "none": return (x) => x;
    case "add": return (x) => x + c.c;
    case "mul": return (x) => x * c.k;
    case "sqrt": return (x) => c.a * Math.sqrt(Math.max(0, x)) + c.b;
    case "linear": { // the lowest grade becomes lo and the highest hi
      const min = values.reduce((a, b) => Math.min(a, b), Infinity), max = values.reduce((a, b) => Math.max(a, b), -Infinity);
      return max > min ? (x) => c.lo + ((x - min) / (max - min)) * (c.hi - c.lo) : (x) => x;
    }
    case "expr": return compileExpr(c.src);
  }
}
/** The new grades, in the same order. A result that is not a number keeps the original grade. */
export function applyFactor(values: number[], c: Curve, o: FactorOpts): number[] {
  const f = curveFn(c, values);
  return values.map((x) => {
    let y = f(x);
    if (!Number.isFinite(y)) y = x;
    if (o.cap) y = Math.min(100, y);
    y = Math.max(0, y);
    y = o.round ? Math.round(y + 1e-9) : Math.round(y * 100) / 100;
    return o.bumpFrom !== null && y >= o.bumpFrom && y < o.pass ? o.pass : y;
  });
}

export interface Kpis { n: number; mean: number; median: number; std: number; pass: number; top: number }
export function kpis(values: number[], pass: number): Kpis {
  const s = summarize(values), pct = (f: (x: number) => boolean) => (values.length ? (values.filter(f).length / values.length) * 100 : 0);
  return { n: s.n, mean: s.mean, median: s.median, std: s.std, pass: pct((x) => x >= pass), top: pct((x) => x >= 90) };
}
export const saved = (before: number[], after: number[], pass: number) => before.filter((x, i) => x < pass && after[i] >= pass).length;
/** Counts per 10 points: 0–9, …, 90–100 (above 100 stays in the last one). */
export function buckets(values: number[]): number[] {
  const out = Array<number>(10).fill(0);
  for (const v of values) out[Math.min(9, Math.max(0, Math.floor(v / 10)))]++;
  return out;
}

const n = (x: number) => String(Math.round(x * 10_000) / 10_000);
export interface Scale { min: number; max: number }
/** The same curve as a Moodle gradebook calculation. The bump to the pass mark isn't expressible in every version, so it is left out. */
export function moodleFormula(c: Curve, o: FactorOpts, values: number[], scale: Scale = { min: 0, max: 100 }, idnumber = "exam"): string {
  // Moodle calculates with points; the curve here works on grades out of 100.
  const ref = `[[${idnumber}]]`, span = scale.max - scale.min;
  const id = scale.min === 0 && scale.max === 100 || !(span > 0) ? ref : scale.min ? `((${ref}-${n(scale.min)})*${n(100 / span)})` : `(${ref}*${n(100 / span)})`;
  let e = id;
  if (c.kind === "add") e = `${id}+${n(c.c)}`;
  else if (c.kind === "mul") e = `${id}*${n(c.k)}`;
  else if (c.kind === "sqrt") e = `${n(c.a)}*sqrt(${id})+${n(c.b)}`;
  else if (c.kind === "linear") {
    const min = values.reduce((a, b) => Math.min(a, b), Infinity), max = values.reduce((a, b) => Math.max(a, b), -Infinity);
    if (max > min) e = `${n(c.lo)}+(${id}-${n(min)})*${n((c.hi - c.lo) / (max - min))}`;
  } else if (c.kind === "expr") { compileExpr(c.src); e = tidy(c.src).replace(/\*\*/g, "^").replace(/\bpow\b/g, "power").replace(/(?<![a-z])x(?![a-z])/g, id); }
  if (o.cap) e = `min(100,${e})`;
  e = e.replace(/\+-/g, "-");
  return `=${o.round ? `round(${e})` : e}`;
}

/** Columns of a gradebook CSV that hold grades. Only the numbers are kept: names and ids are dropped here. */
export function gradeColumns(rows: string[][]): { name: string; values: number[] }[] {
  const [head, ...body] = rows;
  if (!head) return [];
  const skip = /^(id|id number|מספר זהות|מספר מזהה|ת\.?ז\.?|phone|טלפון|participant|username|user ?name|seat|group|section|מקום|מושב|קבוצה|student ?(id|number)|מס(פר)? ?סטודנט|last downloaded.*|הורדה אחרונה.*)$/i;
  return head.flatMap((name, c) => {
    if (skip.test(name.trim())) return [];
    const cells = body.map((r) => (r[c] ?? "").trim()).filter((x) => x && !/^(-|absent|abs|n\/?a|נעדר|נעדרת|לא נבחן|לא נבחנה|לא הגיש|לא הגישה|חסר|פטור)$/i.test(x));
    const nums = cells.map((x) => Number(x.replace(/%$/, "").trim().replace(",", "."))).filter((x) => Number.isFinite(x) && x >= 0 && x <= 200);
    return nums.length >= 2 && nums.length >= cells.length * 0.8 ? [{ name: name.trim().slice(0, 120) || `#${c + 1}`, values: nums }] : [];
  });
}
