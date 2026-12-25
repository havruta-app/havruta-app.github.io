/**
 * Formulas on the whiteboard: a small part of LaTeX laid out as letters and lines, so the same formula can be drawn on the
 * canvas, in an exported picture and in an SVG (KaTeX draws HTML, which a canvas cannot take). The text comes from other
 * people in the room, so nothing here throws: what is not understood is shown as it was written.
 */
export type Op = { s: string; x: number; y: number; fs: number; it: boolean } | { pts: number[]; w: number };
export interface MathBox { w: number; /** above and below the baseline */ a: number; d: number; ops: Op[] }
export type Measure = (s: string, fs: number, italic: boolean) => number;
export const MATH_FONT = '"STIX Two Text", "Cambria Math", Cambria, "Times New Roman", serif';

type Node =
  | { k: "sym"; s: string; it?: boolean; gap?: number }
  | { k: "row"; c: Node[] }
  | { k: "frac"; a: Node; b: Node; bare?: boolean }
  | { k: "sqrt"; a: Node; n?: Node }
  | { k: "script"; b: Node; sup?: Node; sub?: Node }
  | { k: "delim"; l: string; r: string; a: Node }
  | { k: "accent"; t: string; a: Node }
  | { k: "big"; s: string; limits: boolean; word?: boolean }
  | { k: "grid"; rows: Node[][]; left?: boolean };

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
  pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
};
const UPRIGHT: Record<string, string> = {
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", infty: "∞", partial: "∂", nabla: "∇", forall: "∀", exists: "∃", emptyset: "∅",
  ldots: "…", dots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱", angle: "∠", degree: "°", hbar: "ℏ", ell: "ℓ", Re: "ℜ", Im: "ℑ", aleph: "ℵ", neg: "¬", "{": "{", "}": "}", "%": "%", "#": "#", "&": "&", "_": "_", $: "$", "|": "‖",
};
const SPACED: Record<string, string> = {
  pm: "±", mp: "∓", times: "×", cdot: "·", div: "÷", ast: "∗", circ: "∘", oplus: "⊕", otimes: "⊗", cup: "∪", cap: "∩", setminus: "∖", wedge: "∧", land: "∧", vee: "∨", lor: "∨",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼", cong: "≅", propto: "∝", in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
  to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", implies: "⇒", Leftarrow: "⇐", iff: "⇔", Leftrightarrow: "⇔", leftrightarrow: "↔", mapsto: "↦", mid: "∣", parallel: "∥", perp: "⊥", ll: "≪", gg: "≫", vdash: "⊢", models: "⊨",
};
const BIG: Record<string, [string, boolean]> = { sum: ["∑", true], prod: ["∏", true], bigcup: ["⋃", true], bigcap: ["⋂", true], int: ["∫", false], iint: ["∬", false], iiint: ["∭", false], oint: ["∮", false] };
const LIMIT_WORDS = new Set(["lim", "max", "min", "sup", "inf"]);
const WORDS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "exp", "det", "dim", "ker", "gcd", "deg", "arg", "Pr"]);
const SPACE: Record<string, number> = { ",": 0.17, ":": 0.22, ";": 0.28, " ": 0.25, "!": -0.1, quad: 1, qquad: 2 };
const ACCENTS = new Set(["vec", "bar", "overline", "hat", "tilde", "dot", "ddot", "underline"]);
const BB: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", P: "ℙ", E: "𝔼", F: "𝔽", H: "ℍ" };
const DEEP = 24;

function tokens(src: string): string[] {
  return src.match(/\\[a-zA-Z]+|\\[\s\S]|[\s\S]/gu) ?? [];
}
function parse(src: string): Node {
  const tk = tokens(src);
  let i = 0;
  const skip = () => { while (tk[i] === " " || tk[i] === "\n") i++; };
  /** The text of a {group}, as written. */
  const raw = (): string => {
    skip();
    if (tk[i] !== "{") return tk[i++] ?? "";
    let out = "", n = 1; i++;
    while (i < tk.length) { const x = tk[i++]; if (x === "{") n++; else if (x === "}" && --n === 0) break; out += x; }
    return out;
  };
  const arg = (d: number): Node => { skip(); if (tk[i] === "{") { i++; const r = row(d + 1, (x) => x === "}"); i++; return r; } return atom(d + 1) ?? { k: "row", c: [] }; };
  const delim = () => { skip(); const x = tk[i++] ?? "."; return x === "\\{" ? "{" : x === "\\}" ? "}" : x === "\\langle" ? "⟨" : x === "\\rangle" ? "⟩" : x === "\\|" ? "‖" : x; };
  const atom = (d: number): Node | null => {
    const x = tk[i++];
    if (x === undefined) return null;
    if (d > DEEP) return { k: "sym", s: x };
    if (x === "{") { const r = row(d + 1, (y) => y === "}"); i++; return r; }
    if (x === "}") return null;
    if (x[0] !== "\\") {
      if (/\s/.test(x)) return { k: "sym", s: "" };
      if (/[+\-=<>*]/.test(x)) return { k: "sym", s: x === "-" ? "−" : x === "*" ? "∗" : x, gap: 0.22 };
      if (x === ",") return { k: "sym", s: ", " };
      return { k: "sym", s: x === "'" ? "′" : x, it: /[A-Za-z]/.test(x) };
    }
    const c = x.slice(1);
    if (c === "frac" || c === "dfrac" || c === "tfrac") return { k: "frac", a: arg(d), b: arg(d) };
    if (c === "binom") return { k: "delim", l: "(", r: ")", a: { k: "frac", a: arg(d), b: arg(d), bare: true } };
    if (c === "sqrt") {
      skip();
      let n: Node | undefined;
      if (tk[i] === "[") { i++; n = row(d + 1, (y) => y === "]"); i++; }
      return { k: "sqrt", a: arg(d), n };
    }
    if (c === "left") { const l = delim(), a = row(d + 1, (y) => y === "\\right"); i++; return { k: "delim", l, r: delim(), a }; }
    if (c === "begin") {
      const env = raw(), rows: Node[][] = [[]];
      if (env === "array") raw();
      const stop = (y: string) => y === "&" || y === "\\\\" || y === "\\end";
      while (i < tk.length) {
        rows[rows.length - 1].push(row(d + 1, stop));
        const y = tk[i++];
        if (y === "\\\\") rows.push([]); else if (y !== "&") { raw(); break; }
      }
      const g: Node = { k: "grid", rows: rows.filter((r) => r.some((z) => z.k !== "row" || z.c.length)), left: env === "cases" || env.startsWith("align") };
      const [l, r] = env === "pmatrix" ? ["(", ")"] : env === "bmatrix" ? ["[", "]"] : env === "vmatrix" ? ["|", "|"] : env === "cases" ? ["{", "."] : [".", "."];
      return l === "." && r === "." ? g : { k: "delim", l, r, a: g };
    }
    if (c === "text" || c === "mathrm" || c === "operatorname" || c === "textbf" || c === "mathbf") return { k: "sym", s: raw() };
    if (c === "mathbb") { const s = raw(); return { k: "sym", s: BB[s] ?? s }; }
    if (c === "mathcal") return { k: "sym", s: raw(), it: true };
    if (ACCENTS.has(c)) return { k: "accent", t: c, a: arg(d) };
    if (Object.hasOwn(BIG, c)) return { k: "big", s: BIG[c][0], limits: BIG[c][1] };
    if (LIMIT_WORDS.has(c)) return { k: "big", s: c, limits: true, word: true };
    if (WORDS.has(c)) return { k: "sym", s: c, gap: 0.12 };
    if (Object.hasOwn(SPACE, c)) return { k: "sym", s: "", gap: SPACE[c] / 2 };
    if (Object.hasOwn(GREEK, c)) return { k: "sym", s: GREEK[c], it: true };
    if (Object.hasOwn(SPACED, c)) return { k: "sym", s: SPACED[c], gap: 0.22 };
    if (Object.hasOwn(UPRIGHT, c)) return { k: "sym", s: UPRIGHT[c] };
    if (c === "\\") return { k: "sym", s: "", gap: 0.5 };
    return { k: "sym", s: x };
  };
  const row = (d: number, stop: (x: string) => boolean): Node => {
    const c: Node[] = [];
    while (i < tk.length && !stop(tk[i])) {
      if (tk[i] === "^" || tk[i] === "_") {
        const up = tk[i++] === "^", a = arg(d);
        let b = c.pop() ?? { k: "row", c: [] } as Node;
        if (b.k !== "script" || (up ? b.sup : b.sub)) b = { k: "script", b };
        c.push(up ? { ...b, sup: a } : { ...b, sub: a });
        continue;
      }
      const n = atom(d);
      if (n && !(n.k === "sym" && !n.s && !n.gap)) c.push(n);
    }
    return { k: "row", c };
  };
  return row(0, () => false);
}

const shift = (b: MathBox, dx: number, dy: number): Op[] => b.ops.map((o) => ("pts" in o ? { ...o, pts: o.pts.map((v, i) => v + (i % 2 ? dy : dx)) } : { ...o, x: o.x + dx, y: o.y + dy }));
const curve = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => f(i / n)).flat();

function layout(n: Node, fs: number, m: Measure): MathBox {
  const thin = Math.max(0.6, fs * 0.05);
  switch (n.k) {
    case "sym": {
      const g = (n.gap ?? 0) * fs, w = n.s ? m(n.s, fs, !!n.it) : 0;
      return { w: w + g * 2, a: fs * 0.72, d: fs * 0.22, ops: n.s ? [{ s: n.s, x: g, y: 0, fs, it: !!n.it }] : [] };
    }
    case "row": {
      let x = 0, a = fs * 0.72, d = fs * 0.22;
      const ops: Op[] = [];
      n.c.forEach((c, i) => {
        // A sign at the start of a group belongs to the number after it: no gap.
        const b = layout(i === 0 && c.k === "sym" && (c.s === "−" || c.s === "+") ? { ...c, gap: 0.02 } : c, fs, m);
        ops.push(...shift(b, x, 0)); x += b.w; a = Math.max(a, b.a); d = Math.max(d, b.d);
      });
      return { w: x, a, d, ops };
    }
    case "frac": {
      const s = fs * 0.9, p = layout(n.a, s, m), q = layout(n.b, s, m), w = Math.max(p.w, q.w) + fs * 0.24, mid = -fs * 0.27, gap = fs * 0.12;
      return {
        w: w + fs * 0.12, a: -mid + gap + p.d + p.a, d: mid + gap + q.a + q.d,
        ops: [...shift(p, fs * 0.06 + (w - p.w) / 2, mid - gap - p.d), ...shift(q, fs * 0.06 + (w - q.w) / 2, mid + gap + q.a), ...(n.bare ? [] : [{ pts: [fs * 0.06, mid, fs * 0.06 + w, mid], w: thin }])],
      };
    }
    case "sqrt": {
      const p = layout(n.a, fs, m), k = n.n && layout(n.n, fs * 0.6, m), x0 = Math.max(0, (k?.w ?? 0) - fs * 0.25), top = -p.a - fs * 0.14, bot = p.d, x = x0 + fs * 0.62;
      return {
        w: x + p.w + fs * 0.14, a: Math.max(-top + thin, k ? fs * 0.45 + k.a : 0), d: bot,
        ops: [...shift(p, x, 0), { pts: [x0, -fs * 0.22, x0 + fs * 0.14, -fs * 0.3, x0 + fs * 0.32, bot - thin, x - fs * 0.08, top, x + p.w + fs * 0.08, top], w: thin }, ...(k ? shift(k, 0, -fs * 0.45) : [])],
      };
    }
    case "script": {
      const b = layout(n.b, fs, m), s = fs * 0.68, p = n.sup && layout(n.sup, s, m), q = n.sub && layout(n.sub, s, m);
      if (n.b.k === "big" && n.b.limits) {
        const w = Math.max(b.w, p?.w ?? 0, q?.w ?? 0), g = fs * 0.08;
        return { w, a: b.a + (p ? g + p.d + p.a : 0), d: b.d + (q ? g + q.a + q.d : 0), ops: [...shift(b, (w - b.w) / 2, 0), ...(p ? shift(p, (w - p.w) / 2, -b.a - g - p.d) : []), ...(q ? shift(q, (w - q.w) / 2, b.d + g + q.a) : [])] };
      }
      const up = Math.max(fs * 0.36, b.a - s * 0.5), dn = Math.max(fs * 0.18, b.d - s * 0.05), x = b.w + fs * 0.03;
      return { w: x + Math.max(p?.w ?? 0, q?.w ?? 0) + fs * 0.03, a: Math.max(b.a, p ? up + p.a : 0), d: Math.max(b.d, q ? dn + q.d : 0), ops: [...b.ops, ...(p ? shift(p, x, -up) : []), ...(q ? shift(q, x, dn) : [])] };
    }
    case "big": {
      if (n.word) { const w = m(n.s, fs, false); return { w: w + fs * 0.24, a: fs * 0.72, d: fs * 0.1, ops: [{ s: n.s, x: fs * 0.12, y: 0, fs, it: false }] }; }
      const f = fs * 1.5, w = m(n.s, f, false);
      return { w: w + fs * 0.12, a: f * 0.74, d: f * 0.24, ops: [{ s: n.s, x: fs * 0.04, y: fs * 0.12, fs: f, it: false }] };
    }
    case "accent": {
      const b = layout(n.a, fs, m), y = -b.a - fs * 0.06, l = Math.min(b.w * 0.1, fs * 0.05), r = b.w - l, c = b.w / 2, h = fs * 0.12;
      const dot = (x: number): Op => ({ pts: [x, y, x + 0.01, y], w: fs * 0.1 });
      const ops: Op[] = n.t === "vec" ? [{ pts: [l, y, r, y], w: thin }, { pts: [r - h, y - h * 0.8, r, y, r - h, y + h * 0.8], w: thin }]
        : n.t === "hat" ? [{ pts: [c - h * 1.4, y + h * 0.4, c, y - h * 0.8, c + h * 1.4, y + h * 0.4], w: thin }]
        : n.t === "tilde" ? [{ pts: curve(10, (t) => [c + (t - 0.5) * h * 3, y - Math.sin(t * Math.PI * 2) * h * 0.5]), w: thin }]
        : n.t === "dot" ? [dot(c)] : n.t === "ddot" ? [dot(c - h), dot(c + h)]
        : n.t === "underline" ? [{ pts: [0, b.d + fs * 0.04, b.w, b.d + fs * 0.04], w: thin }] : [{ pts: [l, y, r, y], w: thin }];
      return { w: b.w, a: b.a + fs * (n.t === "underline" ? 0 : 0.2), d: b.d + (n.t === "underline" ? fs * 0.1 : 0), ops: [...b.ops, ...ops] };
    }
    case "delim": {
      const b = layout(n.a, fs, m), half = Math.max(b.a - fs * 0.27, b.d + fs * 0.27) + fs * 0.04, y0 = -fs * 0.27 - half, y1 = -fs * 0.27 + half, wd = fs * 0.3;
      const side = (c: string, right: boolean, x: number): Op[] => {
        const X = (v: number) => x + (right ? wd - v : v), lw = thin * 1.1, open = "([{⟨|‖"[")]}⟩|‖".indexOf(c)] ?? c;
        if (open === "(") return [{ pts: curve(14, (t) => [X(wd * 0.8 - Math.sin(t * Math.PI) * wd * 0.55), y0 + (y1 - y0) * t]), w: lw }];
        if (open === "[") return [{ pts: [X(wd * 0.8), y0, X(wd * 0.35), y0, X(wd * 0.35), y1, X(wd * 0.8), y1], w: lw }];
        if (open === "|") return [{ pts: [X(wd / 2), y0, X(wd / 2), y1], w: lw }];
        if (open === "‖") return [{ pts: [X(wd * 0.35), y0, X(wd * 0.35), y1], w: lw }, { pts: [X(wd * 0.65), y0, X(wd * 0.65), y1], w: lw }];
        if (open === "⟨") return [{ pts: [X(wd * 0.75), y0, X(wd * 0.3), (y0 + y1) / 2, X(wd * 0.75), y1], w: lw }];
        if (open === "{") { const my = (y0 + y1) / 2, r = Math.min(wd * 0.35, half / 3); return [{ pts: [X(wd * 0.9), y0, X(wd * 0.62), y0 + r * 0.4, X(wd * 0.52), y0 + r, X(wd * 0.52), my - r, X(wd * 0.42), my - r * 0.35, X(wd * 0.14), my, X(wd * 0.42), my + r * 0.35, X(wd * 0.52), my + r, X(wd * 0.52), y1 - r, X(wd * 0.62), y1 - r * 0.4, X(wd * 0.9), y1], w: lw }]; }
        return [];
      };
      const l = n.l === "." ? 0 : wd, r = n.r === "." ? 0 : wd;
      return { w: l + b.w + r, a: -y0, d: y1, ops: [...(l ? side(n.l, false, 0) : []), ...shift(b, l, 0), ...(r ? side(n.r, true, l + b.w) : [])] };
    }
    case "grid": {
      const cells = n.rows.slice(0, 20).map((r) => r.slice(0, 20).map((c) => layout(c, fs, m))), cols = Math.max(0, ...cells.map((r) => r.length)), gx = fs * (n.left ? 0.5 : 0.8), gy = fs * 0.28;
      const cw = Array.from({ length: cols }, (_, j) => Math.max(0, ...cells.map((r) => r[j]?.w ?? 0))), ha = cells.map((r) => Math.max(fs * 0.7, ...r.map((c) => c.a))), hd = cells.map((r) => Math.max(fs * 0.2, ...r.map((c) => c.d)));
      const H = ha.reduce((s, v, i) => s + v + hd[i], 0) + gy * Math.max(0, cells.length - 1), top = -fs * 0.27 - H / 2, ops: Op[] = [];
      let y = top;
      cells.forEach((r, i) => { let x = 0; r.forEach((c, j) => { ops.push(...shift(c, x + (n.left ? 0 : (cw[j] - c.w) / 2), y + ha[i])); x += cw[j] + gx; }); y += ha[i] + hd[i] + gy; });
      return { w: cw.reduce((s, v) => s + v, 0) + gx * Math.max(0, cols - 1), a: -top, d: top + H, ops };
    }
  }
}

const cache = new Map<string, MathBox>();
/** The formula laid out at one unit per em; draw it scaled. Kept, since the board redraws often. */
export function mathBox(src: string, m: Measure): MathBox {
  let b = cache.get(src);
  if (!b) {
    try { b = layout(parse(src.replace(/^\s*\$+|\$+\s*$/g, "")), 20, m); } catch { b = layout({ k: "sym", s: src.slice(0, 200) }, 20, m); }
    if (cache.size > 300) cache.clear();
    cache.set(src, b);
  }
  return b;
}
/** Size of a formula written at `fs`. */
export function mathSize(src: string, fs: number, m: Measure) { const b = mathBox(src, m), k = fs / 20; return { w: Math.max(8, b.w * k), h: (b.a + b.d) * k }; }
export function drawMath(ctx: CanvasRenderingContext2D, src: string, x: number, y: number, fs: number, color: string, m: Measure) {
  const b = mathBox(src, m), k = fs / 20;
  ctx.save();
  ctx.translate(x, y + b.a * k); ctx.scale(k, k);
  ctx.fillStyle = ctx.strokeStyle = color; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.direction = "ltr"; ctx.lineCap = ctx.lineJoin = "round";
  for (const o of b.ops) {
    if ("pts" in o) { ctx.lineWidth = o.w; ctx.beginPath(); for (let i = 0; i < o.pts.length; i += 2) ctx.lineTo(o.pts[i], o.pts[i + 1]); ctx.stroke(); }
    else { ctx.font = `${o.it ? "italic " : ""}${o.fs}px ${MATH_FONT}`; ctx.fillText(o.s, o.x, o.y); }
  }
  ctx.restore();
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function mathSvg(src: string, x: number, y: number, fs: number, color: string, m: Measure): string {
  const b = mathBox(src, m), k = fs / 20, n = (v: number) => Math.round(v * 100) / 100;
  const parts = b.ops.map((o) => ("pts" in o ? `<polyline points="${o.pts.map(n).join(" ")}" fill="none" stroke="${color}" stroke-width="${n(o.w)}" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<text x="${n(o.x)}" y="${n(o.y)}" font-size="${n(o.fs)}"${o.it ? ' font-style="italic"' : ""}>${esc(o.s)}</text>`));
  return `<g transform="translate(${n(x)} ${n(y + b.a * k)}) scale(${n(k)})" fill="${color}" font-family="${esc(MATH_FONT)}" direction="ltr">${parts.join("")}</g>`;
}
