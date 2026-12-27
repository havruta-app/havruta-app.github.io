/**
 * Trains the tiny net and writes src/algorithms/tinyWeights.ts. `node scripts/tiny-clf/train.mjs` (about half a minute, no packages; the same seed gives the same file).
 * One shared hidden layer, one output layer per task. Patterns are held apart in six folds, and `sure` is chosen on them alone.
 * The benchmark sets are only read to throw out training sentences that are too close to them.
 */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { INTENT, LISTS, MAIL, RECORDING } from "./data.mjs";
import { ask, inputs, plain, unpack } from "../../src/algorithms/tinyNet.ts";
import * as BM from "../../src/algorithms/__benchmarks__/messages.ts";
import * as BMail from "../../src/algorithms/__benchmarks__/mail.ts";
import * as BR from "../../src/algorithms/__benchmarks__/recordings.ts";
import * as BB from "../../src/algorithms/__benchmarks__/blind.ts";
import * as BS from "../../src/algorithms/__benchmarks__/sealed.ts";

const E = process.env, D = 3072, H = +(E.H ?? 12), EPOCHS = +(E.EP ?? 4), LR = +(E.LR ?? 0.08), DROP = +(E.DROP ?? 0.25), DECAY = +(E.DECAY ?? 2e-5), PER = +(E.PER ?? 30), FOLDS = 6;
let seed = 20261227; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (xs) => xs[Math.floor(rnd() * xs.length)], fill = (p) => p.replace(/\{(\w+)\}/g, (_, k) => pick(LISTS[k])).replace(/\s+/g, " ").trim();

const bench = [...Object.values(BM).filter(Array.isArray).flat().flatMap((c) => c[0].split(/[\n.!?]+/)), ...Object.values(BMail).filter(Array.isArray).flat().filter(Array.isArray).map((c) => c[0]),
  ...Object.values(BR).filter(Array.isArray).flat().flatMap((c) => c[1].map((i) => i[0])), ...[BB, BS].flatMap((B) => [...B.MESSAGES, ...B.MAIL].map((c) => c[0])), ...[BB, BS].flatMap((B) => B.RECS.flatMap((c) => c[1].map((i) => i[0])))];
const pairs = (s) => { const w = plain(s).split(" "); return new Set(w.length < 3 ? [w.join(" ")] : w.slice(1).map((x, i) => `${w[i]} ${x}`)); };
const seen = bench.map(pairs).filter((x) => [...x][0]);
const close = (s) => { const a = pairs(s); return seen.some((b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n) >= 0.5; }); };

const HEADS = [["intent", INTENT], ["mail", MAIL], ["recording", RECORDING]].map(([task, by]) => ({ task, labels: Object.keys(by), by }));
let thrown = 0;
// Every pattern belongs to one of six folds. Each fold is judged by a net that never saw its wordings; the shipped net then learns from all of them.
const all = HEADS.flatMap((h, head) => h.labels.flatMap((label, y) => {
  const order = [...h.by[label]].map((p) => [rnd(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return order.flatMap((p, i) => {
    const got = new Set(); for (let k = 0; k < PER * 3 && got.size < PER; k++) { const s = fill(p); if (close(s)) thrown++; else got.add(s); }
    return [...got].map((s) => ({ head, y, s, fold: i % FOLDS, x: [...inputs(s, D)], w: 1 / got.size })); // a pattern counts the same however many sentences it gives
  });
}));

/** Plain stochastic gradient descent with Adagrad. */
function train(set) {
  const total = HEADS.map((h) => h.labels.map(() => 0)); for (const e of set) total[e.head][e.y] += e.w;
  const W = Float32Array.from({ length: D * H }, () => (rnd() - 0.5) * 0.5), b = new Float32Array(H).fill(0.05), V = HEADS.map((h) => Float32Array.from({ length: h.labels.length * H }, () => (rnd() - 0.5) * 0.6)), C = HEADS.map((h) => new Float32Array(h.labels.length));
  const gW = new Float32Array(D * H).fill(0.02), gb = new Float32Array(H).fill(0.02), gV = V.map((v) => new Float32Array(v.length).fill(0.02)), gC = C.map((c) => new Float32Array(c.length).fill(0.02));
  const step = (a, g, i, d, lr) => { g[i] += d * d; a[i] -= (lr * d) / Math.sqrt(g[i]); };
  for (let ep = 0; ep < EPOCHS; ep++) {
    const lr = LR * (1 - ep / (EPOCHS + 1));
    for (let i = set.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [set[i], set[j]] = [set[j], set[i]]; }
    for (const e of set) {
      const L = HEADS[e.head].labels.length, x = e.x.filter(() => rnd() > DROP), hid = Float32Array.from(b); // part of the inputs is hidden each time, so no single word decides
      for (const [k, v] of x) for (let j = 0; j < H; j++) hid[j] += v * W[k * H + j];
      const out = Array.from({ length: L }, (_, l) => { let s = C[e.head][l]; for (let j = 0; j < H; j++) if (hid[j] > 0) s += hid[j] * V[e.head][l * H + j]; return s; });
      const top = Math.max(...out), ex = out.map((o) => Math.exp(o - top)), sum = ex.reduce((p, q) => p + q, 0), scale = (e.w * set.length) / (HEADS.length * L * total[e.head][e.y]);
      const back = new Float32Array(H);
      for (let l = 0; l < L; l++) {
        const d = scale * (ex[l] / sum - (l === e.y ? 0.94 : 0.06 / (L - 1)));
        for (let j = 0; j < H; j++) if (hid[j] > 0) { back[j] += d * V[e.head][l * H + j]; step(V[e.head], gV[e.head], l * H + j, d * hid[j], lr); }
        step(C[e.head], gC[e.head], l, d, lr);
      }
      for (let j = 0; j < H; j++) if (hid[j] > 0) { step(b, gb, j, back[j], lr); for (const [k, v] of x) step(W, gW, k * H + j, back[j] * v + DECAY * W[k * H + j], lr); }
    }
  }
  let big = 0; for (const x of W) big = Math.max(big, Math.abs(x)); const ws = big / 127, r = (n) => Math.round(n * 1e4) / 1e4;
  return { d: D, h: H, heads: HEADS.map((h) => ({ task: h.task, labels: h.labels, sure: 0.5 })), w: Buffer.from(Int8Array.from(W, (x) => Math.round(x / ws)).buffer).toString("base64"), ws, b: [...b].map(r), v: V.map((v) => [...v].map(r)), c: C.map((c) => [...c].map(r)) };
}

const judged = [];
for (let f = 0; f < FOLDS; f++) { const m = unpack(train(all.filter((e) => e.fold !== f))); for (const e of all) if (e.fold === f) { const a = ask(m, HEADS[e.head].task, e.s); judged.push({ ...a, head: e.head, w: e.w, ok: a.label === HEADS[e.head].labels[e.y] }); } }
const packed = train([...all]);
HEADS.forEach((h, i) => {
  const v = judged.filter((a) => a.head === i), sum = (xs) => xs.reduce((n, a) => n + a.w, 0), acc = (xs) => sum(xs.filter((a) => a.ok)) / (sum(xs) || 1);
  // The lowest threshold at which it is right 85 times in 100 on wordings it has not seen (it only speaks where the rules are unsure).
  let sure = 0.99; for (let t = 0.5; t <= 0.99; t += 0.01) if (acc(v.filter((a) => a.p >= t)) >= (E.AIM ?? 0.85)) { sure = t; break; }
  packed.heads[i].sure = Math.round(sure * 100) / 100;
  const on = v.filter((a) => a.p >= sure), pc = (x) => `${(100 * x).toFixed(1)}%`;
  console.log(`${h.task.padEnd(10)} unseen wordings: right ${pc(acc(v))} · from ${sure.toFixed(2)} up: right ${pc(acc(on))}, on ${pc(sum(on) / sum(v))} of them`);
});
const file = `// Made by scripts/tiny-clf/train.mjs. Do not edit.\nimport type { Packed } from "./tinyNet";\nexport const PACKED: Packed = ${JSON.stringify(packed)};\n`;
if (!E.TRY) writeFileSync(new URL("../../src/algorithms/tinyWeights.ts", import.meta.url), file);
console.log(`${all.length} training sentences, ${thrown} thrown out as too close to the benchmark · ${(file.length / 1024).toFixed(1)} KB, ${(gzipSync(file).length / 1024).toFixed(1)} KB gzip`);
