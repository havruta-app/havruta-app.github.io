/**
 * The degree and prerequisites tree: an SVG drawn from prereqGraph.ts, right to left in Hebrew.
 * Tap a course for its details; for a course taken now, "what if I postpone it" marks what it blocks.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, Select } from "../components/ui";
import { blockedBy, buildGraph, type GNode, type NodeStatus } from "./prereqGraph";
import type { PlanCourse } from "./model";
import { NEXT, PLANNED, UNKNOWN, type SemesterGraph } from "../degree/plan";
import { semLabel } from "../util/semester";
import { ALL, type DegreeTrack } from "../grades/degrees";
import { DegreeSwitch, DegreesButton } from "../components/Degrees";
import { AppIcon } from "../components/ui/AppIcons";

const W = 156, H = 46, GX = 56, GY = 14, PAD = 16;
const v = (name: string) => `var(--color-${name})`;
/** Colors as theme variables rather than fill-/stroke- classes, to keep the first-load CSS small. */
const LOOK: Record<NodeStatus | "blocked", { fill: string; line: string; text: string; mark: string }> = {
  done: { fill: v("emerald-50"), line: v("emerald-500"), text: v("emerald-900"), mark: "check" },
  current: { fill: v("sky-50"), line: v("sky-500"), text: v("sky-900"), mark: "dot" },
  open: { fill: v("slate-50"), line: v("slate-400"), text: v("slate-800"), mark: "circle" },
  locked: { fill: v("slate-100"), line: v("slate-300"), text: v("slate-500"), mark: "lock" },
  blocked: { fill: v("rose-50"), line: v("rose-500"), text: v("rose-800"), mark: "ban" },
};
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export interface TreeDegrees { tracks: DegreeTrack[]; view: string; onView: (v: string) => void; /** Undefined: not on the Moodle list and not planned, so its degree isn't known; it shows wherever it is needed. */ of: (code: string) => string | undefined }

export default function DegreeTree({ basket, catalog, has, extra, onExtra, degrees, graph: given, actions }: {
  basket: PlanCourse[]; catalog: PlanCourse[]; has: (code: string) => boolean;
  extra: { from: string; to: string }[]; onExtra: (e: { from: string; to: string }[]) => void;
  /** Only with more than one degree. */
  degrees?: TreeDegrees;
  /** A ready layout by semesters, in place of the one by prerequisites. */
  graph?: SemesterGraph;
  /** What can be done with the chosen course. */
  actions?: (code: string) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.dir() === "rtl";
  const other = useCallback((code: string) => { if (!degrees || degrees.view === ALL) return undefined; const d = degrees.of(code); return d === degrees.view ? undefined : d; }, [degrees]);
  const graph = useMemo(() => given ?? buildGraph({ basket, catalog, has, extra, other }), [given, basket, catalog, has, extra, other]);
  const degreeName = (id?: string) => degrees?.tracks.find((d) => d.id === id)?.name ?? "";
  const tagAll = !!degrees && degrees.view === ALL;
  const from2 = (code: string) => graph.elsewhere.filter((x) => x.to === code);
  const elsewhereText = (code: string) => from2(code).map((x) => `${t(x.done ? "degrees.prereqIn" : "degrees.prereqNow", { name: degreeName(x.degree) })}: ${x.name}`);
  const [sel, setSel] = useState<string | null>(null);
  const [postponed, setPostponed] = useState<string | null>(null);
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const blocked = useMemo(() => (postponed ? blockedBy(postponed, { basket, catalog, has, extra }) : []), [postponed, basket, catalog, has, extra]);
  const blockedSet = new Set(blocked.map((c) => c.code));

  const heads = given?.heads, TOP = heads ? 24 : 0;
  const headName = (h: string) => (h === PLANNED ? t("degree.colPlanned") : h === NEXT ? t("degree.colNext") : h === UNKNOWN ? t("degree.colUnknown") : semLabel(h, t));
  const rows = Math.max(1, ...graph.nodes.map((n) => n.row + 1));
  const full = { w: graph.layers * (W + GX) - GX + PAD * 2, h: rows * (H + GY) - GY + PAD * 2 + TOP };
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const svg = useRef<SVGSVGElement>(null);
  const fit = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  // A wide tree on a phone would be unreadable: start zoomed in, at the first layer.
  useEffect(() => {
    const w = svg.current?.clientWidth || full.w, z = Math.min(4, Math.max(1, (full.w * 0.8) / w));
    setZoom(z); setPan({ x: rtl ? full.w - full.w / z : 0, y: 0 });
  }, [full.w, full.h, rtl]);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const view = { w: full.w / zoom, h: full.h / zoom };
  /** Zoom around the middle of what is on screen. */
  const zoomTo = (z: number) => {
    const next = Math.max(0.6, Math.min(4, z));
    setPan((p) => ({ x: p.x + (full.w / zoom - full.w / next) / 2, y: p.y + (full.h / zoom - full.h / next) / 2 })); setZoom(next);
  };

  const at = (n: GNode) => {
    const x = PAD + n.layer * (W + GX);
    return { x: rtl ? full.w - x - W : x, y: PAD + TOP + n.row * (H + GY) };
  };
  const pos = new Map(graph.nodes.map((n) => [n.code, at(n)]));
  const picked = graph.nodes.find((n) => n.code === sel);
  const nameOf = (c: string) => graph.nodes.find((n) => n.code === c)?.name ?? c;
  const needs = graph.edges.filter((e) => e.to === sel);
  const options = [...graph.nodes].sort((a, b) => a.name.localeCompare(b.name));

  const bar = <div className="flex min-w-0 flex-wrap items-center gap-2">{degrees && <DegreeSwitch tracks={degrees.tracks} view={degrees.view} onView={(v) => { setSel(null); setPostponed(null); degrees.onView(v); }} />}<DegreesButton multi={!!degrees} /></div>;
  if (!graph.nodes.length) return <Card>{bar}<p className="text-sm text-slate-500">{t("tree.empty")}</p></Card>;
  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 grow basis-full flex-wrap items-center gap-2 sm:basis-0">{bar}</div>
        <Button variant="subtle" aria-label={t("tree.zoomIn")} onClick={() => zoomTo(zoom * 1.3)}><AppIcon n="plus" /></Button>
        <Button variant="subtle" aria-label={t("tree.zoomOut")} onClick={() => zoomTo(zoom / 1.3)}><AppIcon n="minus" /></Button>
        <Button variant="subtle" onClick={fit}>{t("tree.fit")}</Button>
      </div>
      <ul className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
        {(["done", "current", "open", ...(heads ? [] : ["locked" as const])] as const).map((s) => <li key={s}><AppIcon n={LOOK[s].mark} /> {t(`tree.status.${s}`)}</li>)}
        <li>━ {t("tree.and")}</li><li>┅ {t("tree.or")}</li>
      </ul>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
        <svg ref={svg} role="group" aria-label={t("tree.title")} className="block w-full" style={{ cursor: "grab", touchAction: "none", height: Math.min(460, Math.max(200, full.h)) }}
          preserveAspectRatio={`${zoom === 1 ? "xMid" : rtl ? "xMax" : "xMin"}YMin meet`} viewBox={`${pan.x} ${pan.y} ${view.w} ${view.h}`}
          onPointerDown={(e) => { if (e.isPrimary) drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false }; }}
          onPointerMove={(e) => {
            const d = drag.current, el = svg.current; if (!d || !el || !e.isPrimary) return;
            const r = el.getBoundingClientRect(), k = Math.max(view.w / r.width, view.h / r.height);
            const dx = e.clientX - d.x, dy = e.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
            if (d.moved) setPan({ x: d.px - dx * k, y: d.py - dy * k });
          }}
          onPointerUp={() => { setTimeout(() => { drag.current = null; }, 0); }} onPointerLeave={() => { drag.current = null; }}>
          {heads?.map((h, i) => { const x = PAD + i * (W + GX), at = rtl ? full.w - x - W / 2 : x + W / 2; return <text key={h} data-head x={at} y={PAD + 8} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: v("slate-600") }}>{headName(h)}</text>; })}
          {graph.edges.map((e) => {
            const a = pos.get(e.from)!, b = pos.get(e.to)!;
            const x1 = rtl ? a.x : a.x + W, x2 = rtl ? b.x + W : b.x, y1 = a.y + H / 2, y2 = b.y + H / 2, m = (x1 + x2) / 2;
            const hot = (postponed === e.from && blockedSet.has(e.to)) || sel === e.from || sel === e.to;
            return <path key={`${e.from}>${e.to}`} d={`M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`} fill="none"
              style={{ stroke: postponed === e.from && blockedSet.has(e.to) ? v("rose-500") : hot ? v("brand-600") : v("slate-300") }}
              strokeWidth={hot ? 2.2 : 1.4} strokeDasharray={e.kind === "or" ? "6 4" : e.kind === "manual" ? "2 4" : undefined} />;
          })}
          {graph.nodes.map((n) => {
            const p = pos.get(n.code)!, hit = blockedSet.has(n.code), l = LOOK[hit ? "blocked" : n.status];
            const pick = () => { if (!drag.current?.moved) setSel(sel === n.code ? null : n.code); };
            return (
              <g key={n.code} role="button" tabIndex={0} data-node={n.code} aria-pressed={sel === n.code} aria-label={[`${n.name}: ${t(`tree.status.${hit ? "locked" : n.status}`)}`, ...elsewhereText(n.code)].join(". ")}
                transform={`translate(${p.x} ${p.y})`} className="cursor-pointer"
                onClick={pick} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(sel === n.code ? null : n.code); } }}>
                <rect width={W} height={H} rx={10} style={{ fill: l.fill, stroke: l.line }} strokeWidth={sel === n.code ? 2.6 : 1.3} />
                <text x={W / 2} y={20} textAnchor="middle" fontSize={12} fontWeight={600} style={{ fill: l.text }}>{short(n.name, 21)}</text>
                <text x={W / 2} y={36} textAnchor="middle" fontSize={10} style={{ fill: v("slate-500") }} direction={tagAll ? undefined : "ltr"}>{[n.name === n.code ? "" : n.code, tagAll && short(degreeName(degrees.of(n.code)), 13)].filter(Boolean).join(" · ")}</text>
                <g transform={`translate(${rtl ? W - 22 : 6} 26) scale(.75)`} style={{ color: l.line }}><AppIcon n={l.mark} /></g>
                {from2(n.code).length > 0 && <g data-elsewhere transform={`translate(${rtl ? 4 : W - 22} 3)`} style={{ color: v(from2(n.code).every((x) => x.done) ? "emerald-600" : "sky-600") }}><title>{elsewhereText(n.code).join("\n")}</title><g transform="scale(.75)"><AppIcon n="cap" /></g></g>}
              </g>
            );
          })}
        </svg>
      </div>

      {picked && (
        <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm" aria-live="polite">
          <p className="font-semibold text-slate-800"><span dir="auto">{picked.name}</span> · {t(`tree.status.${picked.status}`)}</p>
          {needs.length > 0 && <p className="mt-1 text-slate-600">{t("tree.needs")}: {needs.map((e) => `${nameOf(e.from)}${e.kind === "or" ? ` (${t("tree.oneOf")})` : ""}`).join(" · ")}</p>}
          {elsewhereText(picked.code).map((x) => <p key={x} data-prereq-elsewhere className="mt-1 font-medium text-emerald-800"><AppIcon n="cap" /> {x}</p>)}
          {picked.status === "current" && (
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" checked={postponed === picked.code} onChange={(e) => setPostponed(e.target.checked ? picked.code : null)} />
              {t("tree.whatIf")}
            </label>
          )}
          {actions?.(picked.code)}
        </div>
      )}
      {postponed && (
        <p role="status" className={`mt-2 rounded-xl px-3 py-2 text-sm ${blocked.length ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {blocked.length ? <><AppIcon n="ban" /> {t("tree.blocks", { name: nameOf(postponed), count: blocked.length })}: {blocked.slice(0, 8).map((c) => c.name).join(", ")}{blocked.length > 8 && "…"}</> : <><AppIcon n="check" /> {t("tree.blocksNone", { name: nameOf(postponed) })}</>}
        </p>
      )}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-slate-600">{t("tree.manual")}</summary>
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (from && to && from !== to && !extra.some((x) => x.from === from && x.to === to)) onExtra([...extra, { from, to }]); }}>
          <label className="min-w-0 flex-1 text-xs text-slate-500">{t("tree.course")}<Select value={to} onChange={(e) => setTo(e.target.value)}><option value="">—</option>{options.map((n) => <option key={n.code} value={n.code}>{n.name}</option>)}</Select></label>
          <label className="min-w-0 flex-1 text-xs text-slate-500">{t("tree.requires")}<Select value={from} onChange={(e) => setFrom(e.target.value)}><option value="">—</option>{options.map((n) => <option key={n.code} value={n.code}>{n.name}</option>)}</Select></label>
          <Button type="submit" disabled={!from || !to || from === to}>{t("tree.addEdge")}</Button>
        </form>
        <ul className="mt-2 space-y-1">
          {extra.map((e) => <li key={`${e.from}>${e.to}`} className="flex items-center gap-2 text-xs text-slate-600">{t("tree.edge", { to: nameOf(e.to), from: nameOf(e.from) })}
            <button type="button" aria-label={t("tree.removeEdge")} className="px-2 py-1 text-slate-500 hover:text-red-600" onClick={() => onExtra(extra.filter((x) => x !== e))}><AppIcon n="x" /></button></li>)}
        </ul>
      </details>
    </Card>
  );
}
