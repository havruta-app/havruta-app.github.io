/**
 * Study helpers over the notebook:
 *  - localCards: flashcards written in the note itself, no AI needed
 *    (cloze {{c1::…}}, "term :: definition", "Q: … / A: …" pairs).
 *  - conceptGraph + layout: a map of notes, study units and tags with the links between them.
 */
import { expandCloze, hasCloze, type ImportedCard } from "../study/srs";
import { wikiLinks } from "./notes";

const clean = (s: string) => s.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim();

export function localCards(body: string, title: string, max = 200): ImportedCard[] {
  const out: ImportedCard[] = [];
  const lines = body.split(/\r?\n/);
  let inCode = false;
  for (let i = 0; i < lines.length && out.length < max; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const line = clean(raw);
    if (!line) continue;
    if (hasCloze(line)) { for (const c of expandCloze(line)) out.push({ ...c, source: title }); continue; }
    const def = line.match(/^(.{1,120}?)\s+::\s+(.+)$/);
    if (def) { out.push({ front: def[1].trim(), back: def[2].trim(), source: title }); continue; }
    const q = line.match(/^(?:Q|ש|שאלה)\s*[:.]\s*(.+)$/i);
    if (q) {
      const next = clean(lines[i + 1] ?? "");
      const a = next.match(/^(?:A|ת|תשובה)\s*[:.]\s*(.+)$/i);
      if (a) { out.push({ front: q[1].trim(), back: a[1].trim(), source: title }); i++; }
    }
  }
  return out.slice(0, max);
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

/** Deterministic force layout in a w×h box. */
export function layout(g: { nodes: GNode[]; edges: GEdge[] }, w = 900, h = 600, iters = 250): Record<string, { x: number; y: number }> {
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
