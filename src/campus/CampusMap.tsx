/** The campus map, drawn here from open data: search a building, and see where this week's classes are. Works offline after the first look. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { Alert, Button, Card, Input } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { centre, findBuilding, loadMap, matches, pathOf, placeKey, type CampusMapFile, type Site } from "./mapData";
import type { CampusId } from "./types";

interface View { x: number; y: number; w: number }
const WAY = [{ w: 1.6, c: "var(--color-slate-300)" }, { w: 4, c: "var(--color-slate-200)" }, { w: 7, c: "var(--color-slate-200)" }, { w: 11, c: "var(--color-slate-300)" }];
const MINE = "var(--color-amber-300)", PICKED = "var(--color-brand-600)";

export default function CampusMap({ campus, lang, place }: { campus: CampusId; lang: "he" | "en"; place?: string | null }) {
  const { t } = useTranslation();
  const [map, setMap] = useState<CampusMapFile | null>(null), [failed, setFailed] = useState(false);
  const [siteId, setSiteId] = useState(""), [picked, setPicked] = useState<number | null>(null), [q, setQ] = useState("");
  useEffect(() => { let live = true; setMap(null); setFailed(false); setSiteId(""); setPicked(null); void loadMap(campus).then((m) => { if (live) { if (m) setMap(m); else setFailed(true); } }).catch(() => live && setFailed(true)); return () => { live = false; }; }, [campus]);
  useEffect(() => {
    if (!map || !place) return;
    const f = findBuilding(map, place);
    if (f) { setSiteId(f.site.id); setPicked(f.at); } else setQ(place.replace(/\d+/g, "").trim());
  }, [map, place]);
  const slots = useLiveQuery(() => db.classes.filter((c) => !c.deleted).toArray(), []) ?? [];
  const mine = useMemo(() => {
    const out = new Map<string, { site: Site; at: number; titles: Set<string> }>();
    if (map) for (const s of slots) { const f = s.location && findBuilding(map, s.location); if (f) { const k = placeKey(f.site, f.at); (out.get(k) ?? out.set(k, { ...f, titles: new Set() }).get(k)!).titles.add(s.title); } }
    return out;
  }, [map, slots]);
  if (failed) return <Alert tone="error">{t("campus.map.failed")}</Alert>;
  if (!map) return <div className="h-80 animate-pulse rounded-2xl bg-slate-100" role="status" aria-label={t("campus.reading")} />;
  const site = map.sites.find((s) => s.id === siteId) ?? map.sites[0];
  const label = (s: Site, at: number) => { const b = s.buildings[at]; return (lang === "he" ? b[0] || b[1] : b[1] || b[0]) || ""; };
  const spots = site.buildings.flatMap((b, at) => (b[0] || b[1] ? [at] : []));
  const go = (s: Site, at: number) => { setSiteId(s.id); setPicked(at); setQ(""); };
  const seen = new Set<string>();
  const hits = q.trim() ? map.sites.flatMap((s) => s.buildings.flatMap((b, at) => { const k = `${s.id}|${b[0]}|${b[1]}`; if (!matches(b, q) || seen.has(k)) return []; seen.add(k); return [{ s, at }]; })).slice(0, 8) : [];
  const here = picked === null ? null : mine.get(placeKey(site, picked));
  return (
    <Card className="space-y-3">
      <div className="relative">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("campus.map.search")} aria-label={t("campus.map.search")} />
        {q.trim() && (
          <ul className="mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200" aria-label={t("campus.map.results")}>
            {hits.map(({ s, at }) => <li key={placeKey(s, at)}><button type="button" className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50" onClick={() => go(s, at)}>
              <AppIcon n="pin" /><span className="min-w-0 flex-1 break-words">{label(s, at)}</span>{map.sites.length > 1 && <span className="shrink-0 text-xs text-slate-500">{s.name[lang]}</span>}</button></li>)}
            {!hits.length && <li className="px-3 py-2 text-sm text-slate-500">{t("campus.map.none")}</li>}
          </ul>
        )}
      </div>
      {map.sites.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("campus.map.site")}>
          {map.sites.map((s) => <button key={s.id} type="button" aria-pressed={s === site} onClick={() => { setSiteId(s.id); setPicked(null); }} className={`min-h-9 rounded-full px-3 text-sm font-medium ring-1 ${s === site ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-slate-600 ring-slate-200"}`}>{s.name[lang]}</button>)}
        </div>
      )}
      {/* A branch is a few buildings in a city: name them all, so none has to be looked for. */}
      {map.sites.length > 1 && spots.length > 0 && spots.length <= 6 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t("campus.map.here")} data-spots>{spots.map((at) => <li key={at}><button type="button" aria-pressed={at === picked} onClick={() => setPicked(at)} className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 text-start text-sm ring-1 ${at === picked ? "bg-brand-600 text-white ring-brand-600" : "bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100"}`}><AppIcon n="building" /><span>{label(site, at)}</span></button></li>)}</ul>
      )}
      {mine.size > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-800">{t("campus.map.mine")}</h3>
          <div className="flex flex-wrap gap-1.5">{[...mine].map(([k, m]) => <button key={k} type="button" onClick={() => go(m.site, m.at)} className="min-h-9 rounded-full border border-amber-300 bg-amber-50 px-3 text-sm text-amber-800">{label(m.site, m.at)}</button>)}</div>
        </div>
      )}
      <Drawing key={`${campus}.${site.id}`} site={site} picked={picked} onPick={setPicked} mine={new Set([...mine.values()].filter((m) => m.site === site).map((m) => m.at))} label={(at) => label(site, at)} lang={lang} title={site.name[lang]} />
      {picked !== null && label(site, picked) && (
        <div className="rounded-xl bg-slate-50 p-3 text-sm" role="status" data-place>
          <p className="font-semibold text-slate-900"><AppIcon n="pin" /> {label(site, picked)}</p>
          {here && <p className="text-slate-600">{t("campus.map.classes")}: <bdi>{[...here.titles].join(", ")}</bdi></p>}
        </div>
      )}
      <p className="text-xs text-slate-500">{t("campus.map.source")} <a href={map.source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">© {map.source.name}</a></p>
    </Card>
  );
}

/** "בניין נפתלי למדעי החברה ע״ש…" is too long to stand on a map. */
const short = (s: string) => { const x = s.replace(/^(הבניין|בניין|בנין)\s+/, "").replace(/\s*(ע["״']{1,2}ש|על שם).*$/, "").replace(/,.*$/, "").trim() || s; return x.length > 24 ? `${x.slice(0, 23).trimEnd()}…` : x; };

function Drawing({ site, lang, picked, onPick, mine, label, title }: { site: Site; lang: "he" | "en"; picked: number | null; onPick: (at: number | null) => void; mine: Set<number>; label: (at: number) => string; title: string }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 360, h: 420 });
  useEffect(() => {
    const el = box.current!, read = () => setSize({ w: el.clientWidth || 360, h: el.clientHeight || 420 });
    read(); const o = new ResizeObserver(read); o.observe(el); return () => o.disconnect();
  }, []);
  const ratio = size.h / size.w, full = Math.max(site.w, site.h / ratio);
  const clamp = (v: View): View => { const w = Math.min(full, Math.max(90, v.w)), h = w * ratio, mid = (at: number, len: number, all: number) => (len >= all ? (all - len) / 2 : Math.min(all - len, Math.max(0, at))); return { w, x: mid(v.x, w, site.w), y: mid(v.y, h, site.h) }; };
  const [raw, setRaw] = useState<View>({ x: 0, y: 0, w: 1e9 });
  const v = clamp(raw), px = v.w / size.w;
  const zoom = (k: number, cx = v.x + v.w / 2, cy = v.y + (v.w * ratio) / 2) => setRaw((r) => { const o = clamp(r), w = Math.min(full, Math.max(90, o.w * k)), f = w / o.w; return { w, x: cx - (cx - o.x) * f, y: cy - (cy - o.y) * f }; });
  const mids = useMemo(() => site.buildings.map((b) => centre(b[2])), [site]);
  useEffect(() => { if (picked !== null && mids[picked]) { const c = mids[picked], w = Math.min(full, 320); setRaw({ w, x: c.x - w / 2, y: c.y - (w * ratio) / 2 }); } }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const ways = useMemo(() => [3, 2, 1, 0].map((k) => ({ k, d: site.ways.filter((w) => w[0] === k).map((w) => pathOf(w[1], false)).join("") })), [site]);

  const around = useMemo(() => (site.around ?? []).map((q) => pathOf(q, true)).join(""), [site]);
  // A street's name only where the street is long enough for it on the screen.
  const streets = (site.streets ?? []).flatMap(([he, en, x, y, angle, length]) => { const text = (lang === "he" ? he || en : en || he) || ""; return text.length * 5.4 * px < length ? [{ text, x, y, angle }] : []; });

  // Names that fit without covering each other: the picked one, this week's, then the larger buildings.
  const names = useMemo(() => {
    const put: { at: number; x: number; y: number; text: string }[] = [], used: [number, number, number, number][] = [];
    const few = site.buildings.filter((b) => b[0] || b[1]).length <= 6; // a branch: its few buildings are always named
    const order = site.buildings.map((_, i) => i).filter((i) => label(i)).sort((a, b) => Number(b === picked) - Number(a === picked) || Number(mine.has(b)) - Number(mine.has(a)) || mids[b].size - mids[a].size);
    for (const i of order) {
      const m = mids[i], text = short(label(i)), w = (text.length * 6.2 + 8) * px, h = 15 * px;
      if (m.x < v.x || m.x > v.x + v.w || m.y < v.y || m.y > v.y + v.w * ratio) continue;
      const r: [number, number, number, number] = [m.x - w / 2, m.y - h / 2, m.x + w / 2, m.y + h / 2];
      if (!few && i !== picked && !mine.has(i) && m.size < 26 * px) continue;
      if (used.some((u) => r[0] < u[2] && u[0] < r[2] && r[1] < u[3] && u[1] < r[3]) || put.some((p) => p.text === text && Math.hypot(p.x - m.x, p.y - m.y) < 80)) continue;
      used.push(r); put.push({ at: i, x: m.x, y: m.y, text });
    }
    return put;
  }, [site, v.x, v.y, v.w, ratio, px, picked, mine, label, mids]);

  const hold = useRef(new Map<number, { x: number; y: number }>()), moved = useRef(0);
  const at = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => { if (!hold.current.size) moved.current = 0; hold.current.set(e.pointerId, at(e)); };
  const move = (e: React.PointerEvent) => {
    const was = hold.current.get(e.pointerId); if (!was) return;
    const now = at(e), other = [...hold.current].find(([id]) => id !== e.pointerId)?.[1];
    moved.current += Math.hypot(now.x - was.x, now.y - was.y);
    if (moved.current > 6) (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    hold.current.set(e.pointerId, now);
    if (other) { const a = Math.hypot(was.x - other.x, was.y - other.y), b = Math.hypot(now.x - other.x, now.y - other.y); if (a > 5 && b > 5) zoom(a / b, v.x + ((now.x + other.x) / 2) * px, v.y + ((now.y + other.y) / 2) * px); }
    else setRaw((r) => { const o = clamp(r); return { ...o, x: o.x - (now.x - was.x) * px, y: o.y - (now.y - was.y) * px }; });
  };
  const up = (e: React.PointerEvent) => { hold.current.delete(e.pointerId); };
  useEffect(() => { // not passive, so that the page stays still
    const el = box.current!, w = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 1) return; e.preventDefault(); const r = el.getBoundingClientRect(); setRaw((x) => { const o = clamp(x), k = Math.exp(Math.max(-60, Math.min(60, e.deltaY)) / 200), nw = Math.min(full, Math.max(90, o.w * k)), f = nw / o.w, cx = o.x + (e.clientX - r.left) * (o.w / r.width), cy = o.y + (e.clientY - r.top) * (o.w / r.width); return { w: nw, x: cx - (cx - o.x) * f, y: cy - (cy - o.y) * f }; }); };
    el.addEventListener("wheel", w, { passive: false }); return () => el.removeEventListener("wheel", w);
  });
  const step = (dx: number, dy: number) => setRaw({ ...v, x: v.x + dx * v.w * 0.2, y: v.y + dy * v.w * 0.2 });
  const keys = (e: React.KeyboardEvent) => {
    const k = { ArrowLeft: () => step(-1, 0), ArrowRight: () => step(1, 0), ArrowUp: () => step(0, -1), ArrowDown: () => step(0, 1), "+": () => zoom(0.7), "=": () => zoom(0.7), "-": () => zoom(1.4) }[e.key];
    if (k) { e.preventDefault(); k(); }
  };
  return (
    <div ref={box} dir="ltr" className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-50" style={{ height: "min(62vh, 560px)", touchAction: "none" }}>
      <svg viewBox={`${v.x} ${v.y} ${v.w} ${v.w * ratio}`} className="block h-full w-full cursor-grab select-none" role="application" aria-label={t("campus.map.label", { name: title })} tabIndex={0} data-map={site.id}
        onKeyDown={keys} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}>
        {site.area.map((a, i) => <path key={i} d={pathOf(a, true)} fill="var(--color-emerald-50)" stroke="var(--color-emerald-200)" strokeWidth={1.5 * px} />)}
        {ways.map(({ k, d }) => <path key={k} d={d} fill="none" stroke={WAY[k].c} strokeWidth={Math.max(WAY[k].w, 0.8 * px)} strokeLinecap="round" strokeLinejoin="round" />)}
        {site.around && <path d={around} fill="var(--color-slate-200)" stroke="var(--color-white)" strokeWidth={0.6 * px} opacity={0.75} />}
        {streets.map((s) => <text key={`${s.x},${s.y}`} x={s.x} y={s.y} transform={`rotate(${s.angle} ${s.x} ${s.y})`} textAnchor="middle" dominantBaseline="central" fontSize={10 * px} fill="var(--color-slate-500)" stroke="var(--color-slate-50)" strokeWidth={2.5 * px} paintOrder="stroke" pointerEvents="none" style={{ direction: /[\u05d0-\u05ea]/.test(s.text) ? "rtl" : "ltr" }}>{s.text}</text>)}
        {site.buildings.map((b, i) => {
          const named = !!label(i);
          return <path key={i} d={pathOf(b[2], true)} data-at={i} onClick={named ? () => { if (moved.current <= 6) onPick(i); } : undefined} className={named ? "cursor-pointer" : ""}
            fill={i === picked ? PICKED : mine.has(i) ? MINE : named ? "var(--color-brand-200)" : "var(--color-slate-300)"} stroke="var(--color-white)" strokeWidth={0.8 * px} />;
        })}
        {names.map((n) => <text key={n.at} x={n.x} y={n.y} textAnchor="middle" dominantBaseline="central" fontSize={11.5 * px} fontWeight={n.at === picked ? 700 : 600} fill="var(--color-slate-900)" stroke="var(--color-slate-50)" strokeWidth={3 * px} paintOrder="stroke" pointerEvents="none" style={{ direction: /[\u05d0-\u05ea]/.test(n.text) ? "rtl" : "ltr" }}>{n.text}</text>)}
      </svg>
      <div className="absolute bottom-2 end-2 flex flex-col gap-1.5">
        <Button type="button" variant="subtle" aria-label={t("campus.map.in")} onClick={() => zoom(0.6)}><AppIcon n="plus" /></Button>
        <Button type="button" variant="subtle" aria-label={t("campus.map.out")} onClick={() => zoom(1.7)}><AppIcon n="minus" /></Button>
      </div>
    </div>
  );
}
