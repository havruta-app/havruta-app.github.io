/**
 * Study helpers over the notebook:
 *  - localCards: flashcards written in the note itself, no AI needed
 *    (cloze, "term :: definition", questions and answers, toggles, bold terms).
 *  - conceptGraph + layout: a map of notes, study units and tags with the links between them.
 */
import { expandCloze, hasCloze, type ImportedCard } from "../study/srs";
import { cosine, vectors } from "../algorithms/hebrewText";
import { wikiLinks } from "./notes";

const clean = (s: string) => s.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").replace(/^\[[ xX]\]\s+/, "").trim();
const plain = (s: string) => s.replace(/^\*\*([^*]+)\*\*$/, "$1").replace(/\s*[?:]?\s*$/, (x) => (x.includes("?") ? "?" : "")).trim();
/** A line that is a card of its own, so it does not belong to the answer before it. */
const ownCard = (l: string) => /\s::\s|^\*\*[^*]{1,120}(?::\*\*|\*\*\s*[-–—:])/.test(clean(l)) || hasCloze(l) || /^\s*>\s?\[!/.test(l);
const unquote = (l: string) => l.replace(/^\s*>\s?/, "");

/**
 * Cards already written in a note: cloze sentences, "term :: definition", "Q: … / A: …", toggles (the title asks, the inside
 * answers) and a bold term with its definition. Formulas and code are never cut in the middle.
 */
export function localCards(body: string, title: string, max = 200): ImportedCard[] {
  const out: ImportedCard[] = [], seen = new Set<string>();
  const push = (front: string, back: string) => {
    front = front.trim(); back = back.trim();
    const k = `${front}\n${back}`;
    if (!front || !back || out.length >= max || seen.has(k)) return;
    seen.add(k); out.push({ front, back: back.slice(0, 4000), source: title });
  };
  // Toggles pasted as HTML read like the ones written here.
  const lines = body.replace(/<details\b[^<>]*>\s*<summary\b[^<>]*>([^<]*)<\/summary>([^<]*)<\/details>/gi, (_, q: string, a: string) => `\n> [!toggle]- ${q.trim()}\n${a.trim().split("\n").map((l) => `> ${l}`).join("\n")}\n`).split(/\r?\n/);
  let inCode = "";
  for (let i = 0; i < lines.length && out.length < max; i++) {
    const raw = lines[i];
    const fence = /^\s*(?:>\s?)*(```|~~~|\$\$)(.*)/.exec(raw);
    if (inCode) { if (inCode === "$$" ? raw.includes("$$") : fence?.[1] === inCode) inCode = ""; continue; }
    if (fence && !(fence[1] === "$$" && fence[2].includes("$$"))) { inCode = fence[1]; continue; }
    const toggle = raw.match(/^\s*>\s?\[!(?:toggle|\w+(?=\][-+]))\][-+]?\s*(.+)$/i);
    if (toggle) {
      const inside: string[] = [];
      while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1]) && !/^\s*>\s?\[!/.test(lines[i + 1])) inside.push(unquote(lines[++i]));
      const text = inside.join("\n").trim();
      // The questions inside a toggle of toggles are the cards, not the outer title.
      const nested = localCards(text, title, max).filter(() => /^\s*>\s?\[!toggle/im.test(text));
      if (nested.length) nested.forEach((c) => push(c.front, c.back)); else push(plain(toggle[1].trim()), text);
      continue;
    }
    const line = clean(unquote(raw));
    if (!line || /^\[!\w+\]/.test(line) || /^\|/.test(line) || /^#{1,6}\s/.test(line)) continue;
    if (hasCloze(line)) { for (const c of expandCloze(line)) push(c.front, c.back); continue; }
    const def = line.match(/^(.{1,120}?)\s+::\s+(.+)$/) ?? line.match(/^([^:`]{1,120}?)\s*::\s+(.+)$/);
    if (def) { push(plain(def[1]), def[2]); continue; }
    const q = line.match(/^(?:\*\*)?(?:Q|ש|שאלה)\s*[:.]\s*(?:\*\*)?\s*(.+)$/i);
    if (q) {
      const same = q[1].match(/^(.+?)\s+(?:\*\*)?(?:A|ת|תשובה)\s*:\s*(?:\*\*)?\s*(.+)$/i);
      if (same) { push(same[1], same[2]); continue; }
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const a = clean(unquote(lines[j] ?? "")).match(/^(?:\*\*)?(?:A|ת|תשובה)\s*[:.]\s*(?:\*\*)?\s*(.+)$/i);
      if (a) {
        const more = [a[1]];
        while (j + 1 < lines.length && lines[j + 1].trim() && !/^\s*```/.test(lines[j + 1]) && !/^\s*(?:\*\*)?(?:Q|ש|שאלה)\s*[:.]/i.test(clean(lines[j + 1])) && !/^#{1,6}\s/.test(lines[j + 1]) && !ownCard(lines[j + 1])) more.push(lines[++j]);
        push(q[1], more.join("\n")); i = j;
      }
      continue;
    }
    // **Term** - definition, or **Term:** definition. A bold word in the middle of a sentence is not a term.
    const bold = line.match(/^\*\*([^*]{1,120}?)(:?)\*\*\s*([-–—:]?)\s*(.+)$/);
    if (bold && (bold[2] || bold[3])) push(plain(bold[1]), bold[4]);
  }
  return out;
}

export type NodeKind = "note" | "unit" | "tag";
export interface GNode { id: string; label: string; kind: NodeKind; noteId?: string; weight: number }
export interface GEdge { a: string; b: string; kind: "link" | "unit" | "tag" | "next" }

interface NoteLike { id: string; title: string; body: string; tags: string[]; unit?: string; deleted?: boolean }

const key = (s: string) => s.trim().toLowerCase();

/**
 * Notes link to the notes they [[mention]], to their unit and to their tags.
 * Units follow the syllabus order (`unitOrder`), so "next" edges show what comes before what.
 */
export function conceptGraph(notesIn: NoteLike[], unitOrder: string[] = []): { nodes: GNode[]; edges: GEdge[] } {
  const notes = notesIn.filter((n) => !n.deleted);
  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];
  const seen = new Set<string>();
  const edge = (a: string, b: string, kind: GEdge["kind"]) => {
    if (a === b) return;
    const k = [a, b].sort().join("|") + kind;
    if (seen.has(k)) return;
    seen.add(k); edges.push({ a, b, kind });
  };
  const byTitle = new Map(notes.map((n) => [key(n.title), n]));
  for (const n of notes) nodes.set(`n:${n.id}`, { id: `n:${n.id}`, label: n.title, kind: "note", noteId: n.id, weight: 1 });
  const unitNames = new Map<string, string>();
  for (const n of notes) {
    for (const l of wikiLinks(n.body)) {
      const to = byTitle.get(key(l));
      if (to) edge(`n:${n.id}`, `n:${to.id}`, "link");
    }
    if (n.unit?.trim()) {
      const u = `u:${key(n.unit)}`;
      unitNames.set(u, n.unit.trim());
      edge(`n:${n.id}`, u, "unit");
    }
    for (const tag of n.tags) {
      if (!tag.trim()) continue;
      const tg = `t:${key(tag)}`;
      if (!nodes.has(tg)) nodes.set(tg, { id: tg, label: `#${tag.trim()}`, kind: "tag", weight: 0 });
      edge(`n:${n.id}`, tg, "tag");
    }
  }
  for (const [id, label] of unitNames) nodes.set(id, { id, label, kind: "unit", weight: 0 });
  // Tags used by a single note add nothing to the map.
  for (const [id, n] of nodes) if (n.kind === "tag" && edges.filter((e) => e.b === id || e.a === id).length < 2) nodes.delete(id);
  const live = edges.filter((e) => nodes.has(e.a) && nodes.has(e.b));
  // Syllabus order between the units that appear.
  const ordered = unitOrder.map((u) => `u:${key(u)}`).filter((u) => nodes.has(u));
  for (let i = 1; i < ordered.length; i++) live.push({ a: ordered[i - 1], b: ordered[i], kind: "next" });
  for (const e of live) { nodes.get(e.a)!.weight++; nodes.get(e.b)!.weight++; }
  return { nodes: [...nodes.values()], edges: live };
}

/** Notes that talk about the same things and are not linked yet: at most two for each note, the most alike first. */
export function alike(notesIn: NoteLike[], edges: { a: string; b: string }[], least = 0.22): { a: string; b: string; score: number }[] {
  const notes = notesIn.filter((n) => !n.deleted && n.body.trim().length > 40).slice(0, 300), v = vectors(notes.map((n) => `${n.title} ${n.title} ${n.body.slice(0, 6000)}`));
  const linked = new Set(edges.flatMap((e) => [`${e.a}|${e.b}`, `${e.b}|${e.a}`])), all: { a: string; b: string; score: number }[] = [];
  for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) {
    const a = `n:${notes[i].id}`, b = `n:${notes[j].id}`, score = cosine(v[i], v[j]);
    if (score >= least && !linked.has(`${a}|${b}`)) all.push({ a, b, score });
  }
  const n = new Map<string, number>();
  return all.sort((x, y) => y.score - x.score).filter((e) => { const [x, y] = [n.get(e.a) ?? 0, n.get(e.b) ?? 0]; if (x > 1 || y > 1) return false; n.set(e.a, x + 1); n.set(e.b, y + 1); return true; });
}

/** Deterministic force layout in a w×h box. */
export function layout(g: { nodes: { id: string; kind: string }[]; edges: { a: string; b: string }[] }, w = 900, h = 600, iters = 250): Record<string, { x: number; y: number }> {
  const n = g.nodes.length;
  const pos: Record<string, { x: number; y: number }> = {};
  g.nodes.forEach((nd, i) => {
    const a = (2 * Math.PI * i) / Math.max(1, n);
    const r = Math.min(w, h) * (nd.kind === "unit" ? 0.2 : 0.38);
    pos[nd.id] = { x: w / 2 + r * Math.cos(a), y: h / 2 + r * Math.sin(a) };
  });
  const k = Math.min(140, Math.sqrt((w * h) / Math.max(1, n)) * 0.7);
  for (let it = 0; it < iters; it++) {
    const t = (1 - it / iters) * k * 0.5;
    const d: Record<string, { x: number; y: number }> = {};
    for (const a of g.nodes) d[a.id] = { x: 0, y: 0 };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const A = g.nodes[i].id, B = g.nodes[j].id;
      const dx = pos[A].x - pos[B].x || 0.01, dy = pos[A].y - pos[B].y || 0.01;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const f = (k * k) / dist;
      d[A].x += (dx / dist) * f; d[A].y += (dy / dist) * f;
      d[B].x -= (dx / dist) * f; d[B].y -= (dy / dist) * f;
    }
    for (const e of g.edges) {
      const dx = pos[e.a].x - pos[e.b].x, dy = pos[e.a].y - pos[e.b].y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const f = (dist * dist) / k;
      d[e.a].x -= (dx / dist) * f; d[e.a].y -= (dy / dist) * f;
      d[e.b].x += (dx / dist) * f; d[e.b].y += (dy / dist) * f;
    }
    // Gravity keeps separate groups near the middle instead of in the corners.
    for (const a of g.nodes) { d[a.id].x += (w / 2 - pos[a.id].x) * 0.9; d[a.id].y += (h / 2 - pos[a.id].y) * 0.9; }
    for (const a of g.nodes) {
      const v = d[a.id], len = Math.max(1, Math.hypot(v.x, v.y));
      const p = pos[a.id];
      p.x = Math.min(w - 40, Math.max(40, p.x + (v.x / len) * Math.min(len, t)));
      p.y = Math.min(h - 24, Math.max(24, p.y + (v.y / len) * Math.min(len, t)));
    }
  }
  return pos;
}

/** Concepts and links the student added, or the AI built from the course material. Kept per course. */
export interface MapExtra { concepts: { id: string; label: string }[]; links: { a: string; b: string; rel?: string; prereq?: boolean; by: "ai" | "me" }[] }
export const emptyExtra = (): MapExtra => ({ concepts: [], links: [] });

/** Adds the extra concepts (kind "concept") and links to a notes graph. Concepts named like a note become that note. */
export function withExtra(g: { nodes: GNode[]; edges: GEdge[] }, x: MapExtra): { nodes: (GNode | (Omit<GNode, "kind"> & { kind: "concept" }))[]; edges: (GEdge | { a: string; b: string; kind: "custom"; rel?: string; prereq?: boolean })[] } {
  const nodes: (GNode | (Omit<GNode, "kind"> & { kind: "concept" }))[] = g.nodes.map((n) => ({ ...n }));
  const byLabel = new Map(nodes.map((n) => [key(n.label.replace(/^#/, "")), n.id]));
  const idOf = new Map<string, string>();
  for (const c of x.concepts) {
    const hit = byLabel.get(key(c.label));
    if (hit) { idOf.set(c.id, hit); continue; }
    const id = `c:${c.id}`;
    nodes.push({ id, label: c.label, kind: "concept", weight: 0 });
    byLabel.set(key(c.label), id); idOf.set(c.id, id);
  }
  const edges: (GEdge | { a: string; b: string; kind: "custom"; rel?: string; prereq?: boolean })[] = [...g.edges];
  const ids = new Set(nodes.map((n) => n.id));
  const resolve = (r: string) => idOf.get(r) ?? (ids.has(r) ? r : undefined);
  for (const l of x.links) {
    const a = resolve(l.a), b = resolve(l.b);
    if (!a || !b || a === b) continue;
    edges.push({ a, b, kind: "custom", rel: l.rel, prereq: l.prereq });
    for (const n of nodes) if (n.id === a || n.id === b) n.weight++;
  }
  return { nodes, edges };
}

/** The AI's reply ({"concepts":[…],"links":[…]}) as a map: concept names deduplicated, links only between known concepts. */
export function parseAiMap(text: string, maxConcepts = 40): MapExtra | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const a = src.indexOf("{"), z = src.lastIndexOf("}");
  if (a < 0 || z <= a) return null;
  let v: { concepts?: unknown; links?: unknown };
  try { v = JSON.parse(src.slice(a, z + 1)); } catch { return null; }
  const out = emptyExtra();
  const ids = new Map<string, string>();
  for (const c of Array.isArray(v.concepts) ? v.concepts : []) {
    const name = (typeof c === "string" ? c : typeof (c as { name?: unknown })?.name === "string" ? (c as { name: string }).name : "").trim().slice(0, 60);
    if (!name || ids.has(key(name)) || out.concepts.length >= maxConcepts) continue;
    const id = `ai${out.concepts.length}`;
    ids.set(key(name), id); out.concepts.push({ id, label: name });
  }
  for (const l of Array.isArray(v.links) ? v.links : []) {
    const r = l as { from?: unknown; to?: unknown; relation?: unknown; prerequisite?: unknown };
    const f = typeof r.from === "string" ? ids.get(key(r.from)) : undefined, to = typeof r.to === "string" ? ids.get(key(r.to)) : undefined;
    if (!f || !to || f === to) continue;
    out.links.push({ a: f, b: to, rel: typeof r.relation === "string" ? r.relation.trim().slice(0, 40) : undefined, prereq: r.prerequisite === true, by: "ai" });
  }
  return out.concepts.length ? out : null;
}

export function mapPrompt(lang: string): string {
  return `From the course material and notes below, build a concept map in ${lang === "he" ? "Hebrew" : "English"} (keep technical terms as in the material). Pick the 15-30 most important concepts. Link concepts that depend on or relate to each other; mark "prerequisite": true when "from" must be understood before "to". Reply with JSON only: {"concepts": [{"name": "..."}], "links": [{"from": "<concept name>", "to": "<concept name>", "relation": "<2-4 words>", "prerequisite": true|false}]}.`;
}
