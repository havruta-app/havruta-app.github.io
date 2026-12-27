/**
 * Map of the course notebook: notes, study units (in syllabus order) and shared tags, with their links.
 * The AI can build concepts and links from the course material and notes; the student can add concepts and connect any two.
 */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { alike, conceptGraph, emptyExtra, layout, mapPrompt, parseAiMap, withExtra, type MapExtra } from "../notes/concepts";
import type { Note } from "../notes/notes";
import { isDemo } from "../demo/mode";
import { Alert, Button, Input } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

const W = 900;
type Kind = "note" | "unit" | "tag" | "concept";
const FILL: Record<Kind, string> = { note: "#eef2ff", unit: "#fef3c7", tag: "#ecfdf5", concept: "#fdf2f8" };
const STROKE: Record<Kind, string> = { note: "#6366f1", unit: "#d97706", tag: "#059669", concept: "#db2777" };
const uid = () => crypto.randomUUID().slice(0, 8);

const DEMO_MAP = '{"concepts":[{"name":"רקורסיה"},{"name":"משפט המאסטר"},{"name":"עצי חיפוש"},{"name":"עצי AVL"},{"name":"גרפים"},{"name":"BFS"},{"name":"דייקסטרה"},{"name":"ערימה"}],"links":[{"from":"רקורסיה","to":"משפט המאסטר","relation":"ניתוח זמן ריצה","prerequisite":true},{"from":"עצי חיפוש","to":"עצי AVL","relation":"גרסה מאוזנת","prerequisite":true},{"from":"גרפים","to":"BFS","relation":"סריקה","prerequisite":true},{"from":"BFS","to":"דייקסטרה","relation":"הכללה למשקלים","prerequisite":true},{"from":"ערימה","to":"דייקסטרה","relation":"מבנה עזר","prerequisite":true}]}';

export function ConceptMap({ courseId, notes, onOpen }: { courseId: string; notes: Note[]; onOpen: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const kvKey = `conceptMap.${courseId}`;
  const sections = useLiveQuery(() => db.sections.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const extra = useLiveQuery(() => getKV<MapExtra>(kvKey, emptyExtra()), [kvKey]) ?? emptyExtra();
  const save = (x: MapExtra) => setKV(kvKey, x);
  const order = useMemo(() => [...sections].sort((a, b) => Number(a.id.split(":").pop()) - Number(b.id.split(":").pop())).map((s) => s.name), [sections]);
  const g = useMemo(() => withExtra(conceptGraph(notes, order), extra), [notes, order, extra]);
  const H = g.nodes.length < 12 ? 380 : 560;
  const pos = useMemo(() => layout(g, W, H), [g, H]);
  const [soft, setSoft] = useState(() => localStorage.getItem("havruta.map.soft") !== "0");
  const similar = useMemo(() => alike(notes, g.edges), [notes, g]);
  const [focus, setFocus] = useState<string | null>(null);
  const [connect, setConnect] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [newConcept, setNewConcept] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const near = useMemo(() => {
    if (!focus) return null;
    const s = new Set([focus]);
    for (const e of soft ? [...g.edges, ...similar] : g.edges) { if (e.a === focus) s.add(e.b); if (e.b === focus) s.add(e.a); }
    return s;
  }, [focus, g, soft, similar]);
  const label = (id: string) => g.nodes.find((n) => n.id === id)?.label ?? "";
  // A link is stored by the concept's own id, or by the graph id for notes, units and tags.
  const refOf = (id: string) => (id.startsWith("c:") ? id.slice(2) : id);

  async function buildWithAi() {
    if (extra.links.some((l) => l.by === "ai") && !confirm(t("conceptMap.replaceAi"))) return;
    setBusy(true); setErr("");
    try {
      let out = "";
      if (isDemo()) out = DEMO_MAP;
      else {
        const [{ streamChat }, { materialFor }] = await Promise.all([import("../llm/client"), import("../study")]);
        const { text } = await materialFor(courseId, [], 50_000);
        const mine = notes.map((n) => `## ${n.title}${n.unit ? ` (${n.unit})` : ""}\n${n.body.slice(0, 1500)}`).join("\n\n").slice(0, 20_000);
        if (!text.trim() && !mine.trim()) { setErr(t("conceptMap.noMaterial")); return; }
        await streamChat({ system: mapPrompt(i18n.language), context: `${text}\n\n# Notes\n${mine}`, turns: [{ role: "user", text: "Go." }], onText: (d) => { out += d; } });
      }
      const m = parseAiMap(out);
      if (!m) { setErr(t("study.badJson")); return; }
      // Keep what the student added; replace the previous AI map.
      const keepLinks = extra.links.filter((l) => l.by === "me");
      const used = new Set(keepLinks.flatMap((l) => [l.a, l.b]));
      const keepConcepts = extra.concepts.filter((c) => !c.id.startsWith("ai") || used.has(c.id));
      const taken = new Set(keepConcepts.map((c) => c.id));
      const ren = (id: string) => (taken.has(id) ? `${id}-${uid()}` : id);
      const map = new Map(m.concepts.map((c) => [c.id, ren(c.id)]));
      await save({ concepts: [...keepConcepts, ...m.concepts.map((c) => ({ ...c, id: map.get(c.id)! }))], links: [...keepLinks, ...m.links.map((l) => ({ ...l, a: map.get(l.a)!, b: map.get(l.b)! }))] });
      toast(t("conceptMap.built", { count: m.concepts.length }));
    } catch (e) {
      setErr((e as { code?: string }).code === "NO_KEY" ? t("noteCards.noKey") : t("noteCards.aiFail"));
    } finally { setBusy(false); }
  }

  async function pick(id: string, noteId?: string) {
    if (!connect) { if (noteId && focus === id) onOpen(noteId); else setFocus(id); return; }
    if (!from) { setFrom(id); return; }
    if (from === id) { setFrom(null); return; }
    const rel = prompt(t("conceptMap.relPrompt", { a: label(from), b: label(id) }), "") ?? null;
    if (rel === null) { setFrom(null); return; }
    await save({ ...extra, links: [...extra.links, { a: refOf(from), b: refOf(id), rel: rel.trim().slice(0, 40) || undefined, prereq: false, by: "me" }] });
    setFrom(null); toast(t("conceptMap.linked"));
  }
  async function addConcept() {
    const name = newConcept.trim().slice(0, 60);
    if (!name) return;
    await save({ ...extra, concepts: [...extra.concepts, { id: uid(), label: name }] });
    setNewConcept("");
  }
  async function removeLink(i: number) { await save({ ...extra, links: extra.links.filter((_, k) => k !== i) }); }
  async function clearAi() {
    if (!confirm(t("conceptMap.clearAiConfirm"))) return;
    const links = extra.links.filter((l) => l.by === "me");
    const used = new Set(links.flatMap((l) => [l.a, l.b]));
    await save({ concepts: extra.concepts.filter((c) => !c.id.startsWith("ai") || used.has(c.id)), links });
  }
  const linkName = (r: string) => extra.concepts.find((c) => c.id === r)?.label ?? label(r);
  const hasAi = extra.links.some((l) => l.by === "ai");

  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">{t("conceptMap.hint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void buildWithAi()} disabled={busy}>{busy ? <><AppIcon n="sparkles" /> {t("conceptMap.building")}</> : <><AppIcon n="sparkles" /> {hasAi ? t("conceptMap.rebuild") : t("conceptMap.buildAi")}</>}</Button>
        <Button variant={connect ? "primary" : "subtle"} aria-pressed={connect} onClick={() => { setConnect((c) => !c); setFrom(null); setFocus(null); }}><AppIcon n="link" /> {connect ? t("conceptMap.connectOn") : t("conceptMap.connect")}</Button>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addConcept(); }}>
          <Input value={newConcept} onChange={(e) => setNewConcept(e.target.value)} placeholder={t("conceptMap.newConcept")} aria-label={t("conceptMap.newConcept")} className="!w-44" />
          <Button variant="subtle" type="submit" disabled={!newConcept.trim()} aria-label={t("kanban.add")} title={t("kanban.add")}><AppIcon n="plus" /></Button>
        </form>
        {hasAi && <button className="ms-auto text-sm text-slate-500 hover:underline" onClick={() => void clearAi()}>{t("conceptMap.clearAi")}</button>}
      </div>
      {connect && <Alert tone="info">{from ? t("conceptMap.pickSecond", { a: label(from) }) : t("conceptMap.pickFirst")}</Alert>}
      {err && <Alert tone="error">{err}</Alert>}
      {!g.nodes.length ? <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("conceptMap.empty")}</p> : (<>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          {(["note", "unit", "tag", "concept"] as const).map((k) => <span key={k} className="inline-flex items-center gap-1"><svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="5" fill={FILL[k]} stroke={STROKE[k]} /></svg>{t(`conceptMap.kind.${k}`)}</span>)}
          <span>→ {t("conceptMap.next")}</span>
          {similar.length > 0 && <label className="ms-auto inline-flex min-h-8 cursor-pointer items-center gap-1.5"><input type="checkbox" checked={soft} onChange={(e) => { setSoft(e.target.checked); localStorage.setItem("havruta.map.soft", e.target.checked ? "1" : "0"); }} /><svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4 3" /></svg>{t("conceptMap.alike")}</label>}
        </div>
        <div className="overflow-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[640px]" style={{ height: "auto" }} role="img" aria-label={t("conceptMap.title")} onClick={() => setFocus(null)}>
            <defs>
              <marker id="cm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#d97706" /></marker>
              <marker id="cm-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#db2777" /></marker>
            </defs>
            {soft && similar.map((e) => <line key={`${e.a}${e.b}`} data-alike x1={pos[e.a].x} y1={pos[e.a].y} x2={pos[e.b].x} y2={pos[e.b].y} stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="6 5" opacity={near && !(near.has(e.a) && near.has(e.b)) ? 0.15 : 0.8} />)}
            {g.edges.map((e, i) => {
              const a = pos[e.a], b = pos[e.b];
              const dim = near && !(near.has(e.a) && near.has(e.b));
              const custom = e.kind === "custom";
              const arrow = e.kind === "next" ? "url(#cm-arrow)" : custom && "prereq" in e && e.prereq ? "url(#cm-arrow2)" : undefined;
              return (
                <g key={i} opacity={dim ? 0.15 : 0.9}>
                  <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={e.kind === "next" ? "#d97706" : custom ? "#db2777" : e.kind === "link" ? "#6366f1" : "#cbd5e1"} strokeWidth={e.kind === "tag" || e.kind === "unit" ? 1 : 2} strokeDasharray={e.kind === "tag" ? "4 3" : undefined} markerEnd={arrow} />
                  {custom && "rel" in e && e.rel && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" fontSize={11} fill="#9d174d" stroke="#fff" strokeWidth={3} style={{ paintOrder: "stroke" }}>{e.rel}</text>}
                </g>
              );
            })}
            {g.nodes.map((n) => {
              const p = pos[n.id];
              const r = n.kind === "unit" ? 10 + Math.min(10, n.weight) : 6 + Math.min(8, n.weight);
              const dim = near && !near.has(n.id);
              const text = n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label;
              const sel = focus === n.id || from === n.id;
              return (
                <g key={n.id} transform={`translate(${p.x},${p.y})`} opacity={dim ? 0.25 : 1} className="cursor-pointer"
                  onClick={(ev) => { ev.stopPropagation(); void pick(n.id, n.noteId); }}
                  onKeyDown={(ev) => { if (ev.key === "Enter") void pick(n.id, n.noteId); }} tabIndex={0} role="button" aria-label={n.label}>
                  <circle r={r} fill={FILL[n.kind as Kind]} stroke={STROKE[n.kind as Kind]} strokeWidth={sel ? 3.5 : 1.5} />
                  <text y={r + 13} textAnchor="middle" fontSize={n.kind === "unit" ? 13 : 12} fontWeight={n.kind === "unit" || n.kind === "concept" ? 600 : 400} fill="#334155" style={{ paintOrder: "stroke" }} stroke="#fff" strokeWidth={3}>{text}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <p className="text-xs text-slate-500">{connect ? t("conceptMap.connectTip") : t("conceptMap.tip")}</p>
      </>)}
      {!!extra.links.length && (
        <details className="rounded-xl bg-slate-50 p-3 text-sm">
          <summary className="cursor-pointer font-medium">{t("conceptMap.links", { count: extra.links.length })}</summary>
          <ul className="mt-2 space-y-1">
            {extra.links.map((l, i) => (
              <li key={i} className="flex items-center gap-2">
                <span dir="auto">{linkName(l.a)} {l.prereq ? "→" : "—"} {linkName(l.b)}{l.rel ? ` · ${l.rel}` : ""}</span>
                <span className="text-xs text-slate-500">{l.by === "ai" ? <><AppIcon n="sparkles" /> AI</> : t("conceptMap.mine")}</span>
                <button className="act ms-auto text-red-700" onClick={() => void removeLink(i)} aria-label={t("conceptMap.removeLink")}><AppIcon n="trash" /></button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
