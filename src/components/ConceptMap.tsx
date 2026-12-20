/** Map of the course notebook: notes, study units (in syllabus order) and shared tags, with their links. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { conceptGraph, layout, type GNode } from "../notes/concepts";
import type { Note } from "../notes/notes";

const W = 900;
const FILL: Record<GNode["kind"], string> = { note: "#eef2ff", unit: "#fef3c7", tag: "#ecfdf5" };
const STROKE: Record<GNode["kind"], string> = { note: "#6366f1", unit: "#d97706", tag: "#059669" };

export function ConceptMap({ courseId, notes, onOpen }: { courseId: string; notes: Note[]; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const sections = useLiveQuery(() => db.sections.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const order = useMemo(() => [...sections].sort((a, b) => Number(a.id.split(":").pop()) - Number(b.id.split(":").pop())).map((s) => s.name), [sections]);
  const g = useMemo(() => conceptGraph(notes, order), [notes, order]);
  const H = g.nodes.length < 12 ? 380 : 560;
  const pos = useMemo(() => layout(g, W, H), [g, H]);
  const [focus, setFocus] = useState<string | null>(null);
  const near = useMemo(() => {
    if (!focus) return null;
    const s = new Set([focus]);
    for (const e of g.edges) { if (e.a === focus) s.add(e.b); if (e.b === focus) s.add(e.a); }
    return s;
  }, [focus, g]);

  if (!g.nodes.length) return <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("conceptMap.empty")}</p>;
  const lonely = g.nodes.filter((n) => n.kind === "note" && n.weight === 1).length;

  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">{t("conceptMap.hint")}</p>
      <div className="flex flex-wrap gap-3 text-xs text-slate-600">
        {(["note", "unit", "tag"] as const).map((k) => <span key={k} className="inline-flex items-center gap-1"><svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="5" fill={FILL[k]} stroke={STROKE[k]} /></svg>{t(`conceptMap.kind.${k}`)}</span>)}
        <span>→ {t("conceptMap.next")}</span>
        {lonely > 0 && <span className="text-amber-700">{t("conceptMap.lonely", { count: lonely })}</span>}
      </div>
      <div className="overflow-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[640px]" style={{ height: "auto" }} role="img" aria-label={t("conceptMap.title")} onClick={() => setFocus(null)}>
          <defs><marker id="cm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#d97706" /></marker></defs>
          {g.edges.map((e, i) => {
            const a = pos[e.a], b = pos[e.b];
            const dim = near && !(near.has(e.a) && near.has(e.b));
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={e.kind === "next" ? "#d97706" : e.kind === "link" ? "#6366f1" : "#cbd5e1"} strokeWidth={e.kind === "link" || e.kind === "next" ? 2 : 1} strokeDasharray={e.kind === "tag" ? "4 3" : undefined} markerEnd={e.kind === "next" ? "url(#cm-arrow)" : undefined} opacity={dim ? 0.15 : 0.9} />;
          })}
          {g.nodes.map((n) => {
            const p = pos[n.id];
            const r = n.kind === "unit" ? 10 + Math.min(10, n.weight) : 6 + Math.min(8, n.weight);
            const dim = near && !near.has(n.id);
            const label = n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label;
            return (
              <g key={n.id} transform={`translate(${p.x},${p.y})`} opacity={dim ? 0.25 : 1} className="cursor-pointer"
                onClick={(ev) => { ev.stopPropagation(); if (n.noteId && focus === n.id) onOpen(n.noteId); else setFocus(n.id); }}
                onKeyDown={(ev) => { if (ev.key === "Enter" && n.noteId) onOpen(n.noteId); }} tabIndex={0} role="button" aria-label={n.label}>
                <circle r={r} fill={FILL[n.kind]} stroke={STROKE[n.kind]} strokeWidth={focus === n.id ? 3 : 1.5} />
                <text y={r + 13} textAnchor="middle" fontSize={n.kind === "unit" ? 13 : 12} fontWeight={n.kind === "unit" ? 600 : 400} fill="#334155" style={{ paintOrder: "stroke" }} stroke="#fff" strokeWidth={3}>{label}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-xs text-slate-500">{t("conceptMap.tip")}</p>
    </div>
  );
}
