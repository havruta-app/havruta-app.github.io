/** "Is my university in it?": a map of the country to turn, move and come closer to, a search, and what works at each place. */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Ptr } from "react";
import { useTranslation } from "react-i18next";
import { COLLEGES } from "../campus/packs/colleges";
import type { CampusId, CollegeId } from "../campus/types";
import { reducedMotion } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import { INSTITUTIONS } from "../moodle/institutions";
import { REGISTRY } from "../schedule/catalogSchema";
import { startCountry, type Country, type Pin } from "./country";
import map from "./places.json";

const PLACES = map.places as unknown as Record<CampusId, [number, number, string, string][]>;
/** More names people look for. */
const ALSO: Partial<Record<CampusId, string>> = { huji: "ירושלים jerusalem", jce: "ירושלים jerusalem", jct: "ירושלים jerusalem מכון לב", bezalel: "ירושלים jerusalem", bgu: "באר שבע beer sheva", sce: "באר שבע beer sheva", kaye: "באר שבע beer sheva", technion: "חיפה haifa", haifa: "חיפה", tau: "תא", telhai: "תל חי קריית שמונה", mta: "מכללה", smkb: "תל אביב", shenkar: "רמת גן ramat gan", colman: "ראשון לציון", braude: "אורט כרמיאל", ono: "קריית אונו kiryat ono", weizmann: "רחובות", ruppin: "עמק חפר", qsm: "אל קאסמי", oranim: "טבעון tivon", wgalil: "עכו", ariel: "אריאל" };
const plain = (s: string) => s.toLowerCase().replace(/["'׳״.,()’-]/g, " ").replace(/\s+/g, " ").trim();
const listed = (id: string) => INSTITUTIONS.find((i) => i.id === `il-${id}`);

export interface Place { id: CampusId; he: string; en: string; own: string; campuses: string[] }
export const PLACES_LIST: Place[] = (Object.keys(PLACES) as CampusId[]).map((id) => {
  const own = listed(id)?.name, c = COLLEGES[id as CollegeId], he = own?.he ?? c[0], en = own?.en ?? c[1];
  return { id, he, en, own: plain([id, he, en, c?.[0], c?.[1], ALSO[id]].join(" ")), campuses: PLACES[id].map((s) => plain(`${s[2]} ${s[3]}`)) };
});
/**
 * Every word that was typed has to start a word of the name or the city, or of one campus. Answers which campus it is:
 * for "Haifa" the Open University is found by its campus at the port, and its pin stands there.
 */
export function search(q: string): Map<CampusId, number> {
  const words = plain(q).split(" ").filter(Boolean), out = new Map<CampusId, number>();
  const fits = (text: string) => words.every((w) => ` ${text}`.includes(` ${w}`) || (w.length > 3 && text.includes(w)));
  for (const p of PLACES_LIST) { const i = fits(`${p.own} ${p.campuses[0]}`) ? 0 : p.campuses.findIndex((c) => fits(`${p.own} ${c}`)); if (i >= 0) out.set(p.id, i); }
  return out;
}

export default function CountryMap({ onPick }: { onPick?: (id: string) => void }) {
  const { t, i18n } = useTranslation(), lang = i18n.language === "he" ? "he" : "en";
  const [q, setQ] = useState(""), [area, setArea] = useState<CampusId[] | null>(null), [chosen, setChosen] = useState<CampusId | null>(null), [zoomed, setZoomed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef<Country | null>(null);
  const down = useRef(new Map<number, { x: number; y: number }>()), moved = useRef(0);

  const found = useMemo(() => (q.trim() ? search(q) : null), [q]);
  const pins = useMemo<Pin[]>(() => PLACES_LIST.map((p) => ({ id: p.id, x: PLACES[p.id][found?.get(p.id) ?? 0][0], y: PLACES[p.id][found?.get(p.id) ?? 0][1], ready: !!listed(p.id), name: p[lang], sites: PLACES[p.id].map((s) => [s[0], s[1], s[lang === "he" ? 2 : 3]]) })), [lang, found]);
  const list = useMemo(() => { const ids = found ?? (area && new Set(area)); return PLACES_LIST.filter((p) => !ids || ids.has(p.id)).sort((a, b) => +!!listed(b.id) - +!!listed(a.id)); }, [found, area]);

  useEffect(() => { const c = startCountry(canvas.current!, map, reducedMotion(), setZoomed); view.current = c; return () => { c.stop(); view.current = null; }; }, [lang]);
  useEffect(() => { view.current?.show(pins, found && new Set<string>(found.keys()), chosen); }, [pins, found, chosen]);
  const goTo = useCallback((ids: CampusId[] | null, at?: Map<CampusId, number>) => view.current?.look(ids && ids.map((id) => PLACES[id][at?.get(id) ?? 0]).map((s) => ({ x: s[0], y: s[1] }))), []);

  const choose = useCallback((id: CampusId | null) => { setChosen(id); if (id) view.current?.look(PLACES[id].map((s) => ({ x: s[0], y: s[1] }))); }, []);
  const home = () => { setArea(null); setChosen(null); setQ(""); goTo(null); };
  function type(s: string) {
    setQ(s); setArea(null);
    const ids = s.trim() ? search(s) : null;
    if (ids?.size === 1) choose([...ids.keys()][0]); else { setChosen(null); if (!ids) goTo(null); else if (ids.size) goTo([...ids.keys()], ids); }
  }

  // Pinching a trackpad, or Ctrl with the wheel. A plain wheel stays the page's own scroll.
  useEffect(() => {
    const c = canvas.current!, wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); view.current?.zoomBy(Math.exp(-e.deltaY * 0.01), e.offsetX, e.offsetY); };
    c.addEventListener("wheel", wheel, { passive: false }); return () => c.removeEventListener("wheel", wheel);
  }, []);
  const press = (e: Ptr) => { if (e.button) return; if (!down.current.size) moved.current = 0; down.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: Ptr<HTMLCanvasElement>) => {
    const v = view.current, p = down.current.get(e.pointerId); if (!v) return;
    if (!p) { if (e.pointerType === "mouse") e.currentTarget.style.cursor = v.hover(e.nativeEvent.offsetX, e.nativeEvent.offsetY) ? "pointer" : ""; return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y, other = [...down.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const box = e.currentTarget.getBoundingClientRect(), was = { x: p.x - other.x, y: p.y - other.y }, now = { x: e.clientX - other.x, y: e.clientY - other.y };
      moved.current = 99; v.pan(dx / 2, dy / 2);
      v.zoomBy(Math.hypot(now.x, now.y) / Math.max(1, Math.hypot(was.x, was.y)), (e.clientX + other.x) / 2 - box.x, (e.clientY + other.y) / 2 - box.y);
      let a = Math.atan2(now.y, now.x) - Math.atan2(was.y, was.x); if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; v.spin(a);
    } else if ((moved.current += Math.abs(dx) + Math.abs(dy)) > 6) { if (zoomed && !e.shiftKey) v.pan(dx, dy); else v.turn(dx, e.pointerType === "touch" ? 0 : dy); }
    p.x = e.clientX; p.y = e.clientY;
  };
  const lift = (e: Ptr<HTMLCanvasElement>) => {
    const mine = down.current.delete(e.pointerId); if (!down.current.size) view.current?.release();
    if (!mine || e.type === "pointercancel" || moved.current > 6) return;
    const g = view.current?.at(e.nativeEvent.offsetX, e.nativeEvent.offsetY); if (!g) return;
    const ids = g.pins.map((p) => p.id as CampusId);
    if (ids.length === 1) return choose(ids[0]);
    setChosen(null); setQ(""); setArea(ids); goTo(ids);
  };

  const one = chosen && PLACES_LIST.find((p) => p.id === chosen), inst = chosen ? listed(chosen) : undefined;
  return (
    <div className="l-map" data-country data-zoomed={zoomed || undefined}>
      <div className="l-map-stage">
        <canvas ref={canvas} role="img" aria-label={t("welcome.map.alt", { n: pins.length })} onPointerDown={press} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift} onPointerLeave={(e) => { if (!down.current.size) view.current?.hover(-99, -99); e.currentTarget.style.cursor = ""; }} />
        <div className="l-map-tools">
          <button type="button" onClick={() => view.current?.zoomBy(1.8)} aria-label={t("welcome.map.in")}><AppIcon n="plus" /></button>
          <button type="button" onClick={() => view.current?.zoomBy(1 / 1.8)} aria-label={t("welcome.map.out")}><AppIcon n="minus" /></button>
          <button type="button" onClick={home} aria-label={t("welcome.map.home")} disabled={!zoomed && !chosen && !area && !q}><AppIcon n="refresh" /></button>
        </div>
      </div>
      <ul className="l-map-key"><li><i />{t("welcome.map.listed")}</li><li><i />{t("welcome.map.byAddress")}</li></ul>

      <div className="l-map-side">
        <label className="l-map-find"><AppIcon n="search" /><input type="search" value={q} onChange={(e) => type(e.target.value)} placeholder={t("welcome.map.find")} aria-label={t("welcome.map.find")} autoComplete="off" /></label>
        <div className="l-map-what" aria-live="polite">
          {one ? (
            <div className="l-map-card" data-place={one.id}>
              <div className="l-map-name"><h4>{one[lang]}</h4><button type="button" onClick={() => setChosen(null)} aria-label={t("common.close")}><AppIcon n="x" /></button></div>
              <ul>
                <li><AppIcon n="cap" />{t(inst ? (inst.verified ? "welcome.map.ready" : "welcome.map.unchecked") : "welcome.map.address")}</li>
                {REGISTRY.some((r) => r.id === one.id && r.status !== "manual-import") && <li><AppIcon n="calendar" />{t("welcome.map.catalog")}</li>}
                <li><AppIcon n="pin" />{t("welcome.map.campus", { count: PLACES[one.id].length })}</li>
              </ul>
              {onPick && <button type="button" onClick={() => onPick(inst?.id ?? "custom")} className="l-btn l-gold">{t("welcome.map.connect")}</button>}
            </div>
          ) : <p className="l-map-count">{found && !found.size ? t("welcome.map.none") : found || area ? t("welcome.map.some", { count: list.length }) : t("welcome.map.all", { n: pins.length })}</p>}
        </div>
        <ul className="l-map-list" data-short={list.length < 9 || undefined}>{list.map((p) => <li key={p.id}><button type="button" aria-pressed={p.id === chosen} onClick={() => choose(p.id)}><i data-listed={!!listed(p.id) || undefined} />{p[lang]}</button></li>)}</ul>
      </div>
    </div>
  );
}
