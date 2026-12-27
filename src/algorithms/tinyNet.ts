/**
 * A very small neural net that gives a second opinion where the written rules are unsure. It runs on the device in well
 * under a millisecond, knows nothing about any person, and learns nothing by itself: the student's own corrections only
 * lean its answers a little (`lean`), here and nowhere else. Trained by scripts/tiny-clf/train.mjs; whether it is used at
 * all for a task is decided by the benchmark (src/algorithms/__benchmarks__/gate.test.ts), not by hope.
 */
/** What the gate decided (gate.test.ts fails when this and the numbers disagree). None: the app never loads the net. */
export const USED = { intent: false, mail: false, recording: false };
export type Task = "intent" | "mail" | "recording";
export interface Head { task: Task; labels: string[]; /** Below this the rules decide alone. */ sure: number }
/** Weights as signed bytes: `d`×`h` hidden, then `h`×labels, each column of numbers with its own scale. */
export interface Model { d: number; h: number; heads: Head[]; w: Int8Array; ws: number; b: number[]; v: number[][]; c: number[][] }
export interface Packed extends Omit<Model, "w"> { w: string }
export interface Answer { label: string; p: number; sure: boolean }
export type Lean = Partial<Record<Task, Record<string, number>>>;

/** Dates, times and numbers say where, not what: they are replaced by one sign each. */
export const plain = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/["'׳״’`]/g, "")
  .replace(/\d{1,2}:\d{2}/g, " שעהx ").replace(/\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?/g, " תאריךx ").replace(/\d+/g, " מספרx ").replace(/[^\p{L}?]+/gu, " ").trim();
/** Which inputs a text switches on: words, pairs of words, and pieces of words of three and four letters. */
export function inputs(text: string, d: number): Map<number, number> {
  const on = new Map<number, number>(), words = plain(text).split(" ").filter(Boolean).slice(0, 60);
  const add = (s: string, x: number) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; const k = (h >>> 0) % d; on.set(k, (on.get(k) ?? 0) + x); };
  words.forEach((w, i) => {
    add(`w${w}`, 1.5); add(`b${words[i - 1] ?? "^"} ${w}`, 1);
    const p = `<${w}>`; for (const n of [3, 4]) for (let j = 0; j + n <= p.length; j++) add(p.slice(j, j + n), 0.5);
  });
  let len = 0; for (const x of on.values()) len += x * x; len = Math.sqrt(len) || 1;
  for (const [k, x] of on) on.set(k, x / len);
  return on;
}
export function unpack(p: Packed): Model {
  const raw = atob(p.w), w = new Int8Array(raw.length); for (let i = 0; i < raw.length; i++) w[i] = raw.charCodeAt(i);
  if (w.length !== p.d * p.h || p.b.length !== p.h) throw new Error("BAD_MODEL");
  return { ...p, w };
}
export function ask(m: Model, task: Task, text: string, lean?: Lean): Answer | null {
  const at = m.heads.findIndex((h) => h.task === task); if (at < 0) return null;
  const head = m.heads[at], hid = Float32Array.from(m.b);
  for (const [k, x] of inputs(text, m.d)) for (let j = 0; j < m.h; j++) hid[j] += x * m.w[k * m.h + j] * m.ws;
  const out = head.labels.map((l, i) => { let s = m.c[at][i] + (lean?.[task]?.[l] ?? 0); for (let j = 0; j < m.h; j++) if (hid[j] > 0) s += hid[j] * m.v[at][i * m.h + j]; return s; });
  const top = Math.max(...out), ex = out.map((x) => Math.exp(x - top)), sum = ex.reduce((a, b) => a + b, 0), i = out.indexOf(top);
  return { label: head.labels[i], p: ex[i] / sum, sure: ex[i] / sum >= head.sure };
}
/** How the student's corrections lean the answers: every "you said X, it is Y" moves a little, up to a limit. */
export function leanOf(list: { task: Task; said: string; want: string }[]): Lean {
  const out: Lean = {};
  for (const f of list.slice(-200)) if (f.said !== f.want) {
    const t = (out[f.task] ??= {}), move = (l: string, x: number) => { t[l] = Math.max(-1, Math.min(1, (t[l] ?? 0) + x)); };
    move(f.said, -0.1); move(f.want, 0.1);
  }
  return out;
}
