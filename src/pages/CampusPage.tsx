/** The extras for the student's own university: links, past grade statistics, deadlines from other systems, and how fresh the data is. */
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CAMPUS_IDS, COLLEGE_IDS, type CampusId, type CampusManifest, type CampusPack, type ExternalPortal } from "../campus/types";
import { loadPack } from "../campus/registry";
import { COLLEGES } from "../campus/packs/colleges";
import { loadManifest } from "../campus/data";
import { useCampuses } from "../campus/useCampuses";
import CourseInsights from "../campus/CourseInsights";
import { campusCatalog, hasCatalog } from "../campus/catalog";
import { lecturersOf } from "../campus/staff";
import { codeForms } from "../mail/match";
import type { PlanCourse } from "../schedule/model";
import { disconnectPortal, fetchPortal, portalAddress, PortalFail, portalsReady, portalStates, removePortalItems, savePortal, applyRefresh, savePortalItems, type PortalError, type PortalItem, type PortalState } from "../campus/portals";
import { detectExtension } from "../moodle/extension";
import { isDemo } from "../demo/mode";
import { ISSUES_URL } from "../components/StuckHelp";
import { Alert, Button, Card, Input, PageTitle, Select } from "../components/ui";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import { toast } from "../components/fx";

const ExtensionGuide = lazy(() => import("../components/ExtensionGuide").then((m) => ({ default: m.ExtensionGuide })));
const CampusMap = lazy(() => import("../campus/CampusMap"));

export default function CampusPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith("he") ? "he" : "en";
  const { ids, mayPreview, preview } = useCampuses();
  const [manifest, setManifest] = useState<CampusManifest | null>(null);
  useEffect(() => { void loadManifest().then(setManifest).catch(() => {}); }, []);
  if (!ids) return null;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageTitle n="building" tone="teal">{t("campus.title")}</PageTitle>
      {mayPreview && (
        <Card className="space-y-2">
          <p className="text-xs text-slate-500">{t(isDemo() ? "campus.previewDemo" : "campus.previewAdmin")}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("campus.pick")}>
            {CAMPUS_IDS.map((id) => {
              const on = ids.length === 1 && ids[0] === id;
              return <button key={id} type="button" aria-pressed={on} onClick={() => preview(id)} className={`min-h-9 rounded-full px-3 text-sm font-medium ring-1 transition ${on ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-slate-600 ring-slate-200"}`}>{t(`campus.name.${id}`)}</button>;
            })}
            <div className="w-full sm:w-64"><Select value={ids.length === 1 && (COLLEGE_IDS as string[]).includes(ids[0]) ? ids[0] : ""} onChange={(e) => e.target.value && preview(e.target.value as CampusId)} aria-label={t("campus.moreSites")}>
              <option value="">{t("campus.moreSites")}</option>
              {COLLEGE_IDS.map((id) => [id, COLLEGES[id][lang === "he" ? 0 : 1]] as const).sort((a, b) => a[1].localeCompare(b[1], lang)).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select></div>
            {!isDemo() && <button type="button" onClick={() => preview(null)} className="min-h-9 rounded-lg px-2 text-sm text-brand-700 hover:underline">{t("campus.mine")}</button>}
          </div>
        </Card>
      )}
      {!ids.length && <Card><p className="text-sm leading-relaxed text-slate-600">{t("campus.none")}</p></Card>}
      {ids.map((id) => <Pack key={id} id={id} lang={lang} status={manifest?.packs[id]} />)}
    </div>
  );
}

function Pack({ id, lang, status }: { id: CampusId; lang: "he" | "en"; status?: CampusManifest["packs"][CampusId] }) {
  const { t, i18n } = useTranslation();
  const [pack, setPack] = useState<CampusPack | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; setPack(null); void loadPack(id).then((p) => live && setPack(p)).catch(() => live && setFailed(true)); return () => { live = false; }; }, [id]);
  const { tab: asked, place } = useTab();
  if (failed) return <Alert tone="error">{t("campus.loadFailed")}</Alert>;
  if (!pack) return null;
  const name = pack.displayName[lang];
  // Only what this institution has: some publish no course list, and only a few have deadlines outside Moodle.
  const tabs = TABS.filter(([k]) => (k !== "courses" || hasCatalog(id)) && (k !== "deadlines" || pack.externalPortals.length > 0));
  const tab = tabs.some(([k]) => k === asked) ? asked : tabs[0][0];
  const day = status?.lastSuccessAt && new Date(status.lastSuccessAt).toLocaleDateString(i18n.language, { dateStyle: "medium" });
  const report = `${ISSUES_URL}?${new URLSearchParams({ labels: `campus-pack-drift,${id}`, title: `[campus] ${id}: something changed`, body: `Campus: ${id}\nWhat changed or stopped working:\n\n(Please don't include personal details, grades or passwords.)` })}`;
  return (
    <div className="space-y-4" data-campus={id}>
      <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1" aria-label={name}>
        {tabs.map(([k, icon]) => <a key={k} href={`#/campus?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`flex min-h-10 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center text-xs font-medium sm:flex-row sm:text-sm ${tab === k ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"}`}><AppIcon n={icon} /> {t(`campus.tab.${k}`)}</a>)}
      </nav>
      {tab === "courses" && <CourseFinder pack={pack} />}
      {tab === "map" && <Suspense fallback={<div className="h-80 animate-pulse rounded-2xl bg-slate-100" />}><CampusMap campus={id} lang={lang} place={place} /></Suspense>}
      {tab === "sites" && (
        <Card className="space-y-3">
          <div><h2 className="font-bold text-slate-900">{t("campus.sites")}</h2><p className="text-sm leading-relaxed text-slate-600">{t("campus.sitesHint")}</p></div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {pack.campusShortcuts.filter((s) => !s.url.startsWith("#")).map((s) => (
              <li key={s.id}><a href={s.url} target="_blank" rel="noopener noreferrer" className="flex h-full min-h-12 items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-slate-300 hover:bg-slate-50">
                <IconBadge n={s.icon} tone="teal" size={32} />
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{s.label[lang]}</span>{s.note && <span className="block text-xs leading-relaxed text-slate-500">{s.note[lang]}</span>}</span>
                <span className="text-slate-400"><AppIcon n="external" /></span>
              </a></li>
            ))}
          </ul>
        </Card>
      )}
      {tab === "deadlines" && <Card className="space-y-4">
        <div>
          <h2 className="font-bold text-slate-900">{t("campus.connect", { name })}</h2>
          <p className="text-sm leading-relaxed text-slate-600">{t("campus.connectHint")}</p>
        </div>
        {pack.externalPortals.map((p) => <Portal key={p.source} p={p} lang={lang} />)}
      </Card>}
      <p className="px-1 text-xs leading-relaxed text-slate-500">
        {status?.status === "ok" && day && <>{t("campus.fresh", { date: day })} · </>}
        {status?.status === "stale" && <>{t("campus.stale", { date: day || "—" })} · </>}
        <a href={report} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">{t("campus.report")}</a>
      </p>
    </div>
  );
}

/** Any course of this university, by name or number: what past semesters and other students say about it. */
function CourseFinder({ pack }: { pack: CampusPack }) {
  const { t } = useTranslation();
  const id = pack.institutionId;
  const [q, setQ] = useState(""), [picked, setPicked] = useState<PlanCourse | null>(null);
  const [cat, setCat] = useState<Awaited<ReturnType<typeof campusCatalog>> | null>(null), [failed, setFailed] = useState(false);
  const wanted = q.trim().length > 1;
  useEffect(() => {
    if (!wanted || cat) return;
    let live = true; setFailed(false);
    void campusCatalog(id).then((c) => live && setCat(c)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [wanted, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const digits = q.replace(/\D/g, ""), words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const forms = digits.length >= 5 ? codeForms(digits) : digits.length >= 3 ? [digits] : [];
  const hits = !wanted || !cat ? [] : cat.list.filter((c) => (forms.length ? forms.some((f) => c.code.replace(/\D/g, "").includes(f)) : words.every((w) => c.name.toLowerCase().includes(w)))).slice(0, 12);
  async function pick(c: PlanCourse) {
    setPicked(c); setQ("");
    if (cat?.full) await cat.full(c.code).then((f) => setPicked((p) => (p?.code === c.code ? f : p))).catch(() => { /* the name is enough */ });
  }
  const typed = forms.find((f) => f.length >= 7); // a course that isn't taught this semester still has a past
  return (
    <Card className="space-y-3">
      <div><h2 className="font-bold text-slate-900">{t("campus.finder")}</h2><p className="text-sm leading-relaxed text-slate-600">{t(pack.histogramLoader ? "campus.finderHint" : "campus.finderHintOwn")}</p></div>
      <div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("campus.finderPh")} aria-label={t("campus.finderPh")} />
        {wanted && (
          <ul className="mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200" aria-label={t("campus.finder")}>
            {hits.map((c) => <li key={c.code}><button type="button" className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50" onClick={() => void pick(c)}><span dir="ltr" className="font-mono text-xs text-slate-500">{c.code}</span><span className="min-w-0 flex-1 break-words">{c.name}</span></button></li>)}
            {!hits.length && (typed ? <li><button type="button" className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50" onClick={() => { setPicked({ code: typed, name: "", groups: [] } as unknown as PlanCourse); setQ(""); }}><AppIcon n="search" /> {t("campus.byNumber", { code: typed })}</button></li>
              : <li className="px-3 py-2 text-sm text-slate-500" role="status">{t(failed ? "campus.loadFailed" : cat ? "campus.noHits" : "campus.reading")}</li>)}
          </ul>
        )}
      </div>
      {picked && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-3" data-picked={picked.code}>
          <p className="font-semibold text-slate-900">{picked.name && <bdi>{picked.name} </bdi>}<span dir="ltr" className="font-mono text-xs font-normal text-slate-500">{picked.code}</span></p>
          <CourseInsights institutionId={`il-${id}`} code={picked.code} lecturers={lecturersOf(picked)} />
          <a href="#/schedule" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline"><AppIcon n="grid" /> {t("campus.toTimetable")}</a>
        </div>
      )}
    </Card>
  );
}

const TABS = [["courses", "search"], ["map", "map"], ["deadlines", "clock"], ["sites", "building"]] as const;
/** The open tab, and the place to show on the map, are in the address. */
function useTab() {
  const read = () => { const p = new URLSearchParams(location.hash.split("?")[1] ?? ""); return { tab: TABS.find(([k]) => k === p.get("tab"))?.[0] ?? "courses", place: p.get("place") }; };
  const [v, setV] = useState(read);
  useEffect(() => { const h = () => setV(read()); window.addEventListener("hashchange", h); return () => window.removeEventListener("hashchange", h); }, []);
  return v;
}

function Portal({ p, lang }: { p: ExternalPortal; lang: "he" | "en" }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<PortalState | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(p.example);
  const [found, setFound] = useState<PortalItem[] | null>(null), [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false), [err, setErr] = useState<PortalError | "address" | "partial" | "">("");
  const [ready, setReady] = useState(portalsReady());
  const onExtension = useCallback(() => setReady(portalsReady()), []);
  const load = () => portalStates().then((s) => setState(s[p.source] ?? null));
  useEffect(() => { void load(); if (!isDemo()) void detectExtension().then(() => setReady(portalsReady())); }, [p.source]); // eslint-disable-line react-hooks/exhaustive-deps
  const fail = (e: unknown) => setErr(e instanceof PortalFail ? e.code : "network");
  const day = (s: number) => new Date(s * 1000).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  async function connect() {
    const pages = [...new Set(text.split(/\s+/).filter(Boolean).map((x) => portalAddress(p, x)))];
    if (!pages.length || pages.length > 8 || pages.includes(null)) return setErr("address");
    setBusy(true); setErr("");
    try { const r = await fetchPortal(p, pages as string[], true); setSkip(new Set()); setFound(r.items); if (r.missed) setErr("partial"); } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function add() {
    const items = (found ?? []).filter((i) => !skip.has(i.externalId));
    const n = await savePortalItems(p.source, items);
    await savePortal(p.source, { pages: text.split(/\s+/).map((x) => portalAddress(p, x)).filter((x): x is string => !!x), lastSync: Date.now(), count: items.length, skip: [...skip] });
    toast(n ? t("campus.added", { count: n }) : t("campus.upToDate"));
    setFound(null); setOpen(false); await load();
  }
  // Opening this screen refreshes what is older than 12 hours, quietly: no permission window and no error message.
  const stale = !!state && !isDemo() && ready === "ok" && Date.now() - (state.lastSync ?? 0) > 12 * 3600e3;
  useEffect(() => {
    if (!stale || !state) return;
    setBusy(true);
    void fetchPortal(p, state.pages).then((r) => applyRefresh(p.source, r)).then(load).catch(() => {}).finally(() => setBusy(false));
  }, [stale]); // eslint-disable-line react-hooks/exhaustive-deps
  async function sync() {
    if (!state) return;
    setBusy(true); setErr("");
    try {
      const r = await fetchPortal(p, state.pages, true), n = await applyRefresh(p.source, r);
      if (r.missed) setErr("partial");
      else toast(n ? t("campus.updated", { count: n }) : t("campus.upToDate")); await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function off() {
    if (!confirm(t("campus.offConfirm", { name: p.label[lang] }))) return;
    await removePortalItems(p.source); await disconnectPortal(p.source); setFound(null); setOpen(false); await load();
  }
  if (state === undefined) return null;
  const on = !!state;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-3" data-portal={p.source}>
      <label className="flex min-h-10 items-center gap-3">
        <input type="checkbox" role="switch" className="h-4 w-4 shrink-0" checked={on || open} disabled={busy} onChange={() => (on ? void off() : (setOpen(!open), setFound(null), setErr("")))} />
        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">{p.label[lang]}</span>
      </label>
      {on && !open && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="me-auto">{state.lastSync && t("campus.lastSync", { date: day(state.lastSync / 1000), count: state.count ?? 0 })}</span>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void sync()}><AppIcon n="refresh" /> {t(busy ? "campus.reading" : "campus.syncNow")}</Button>
        </div>
      )}
      {open && !on && (ready !== "ok" ? (
        <Alert>{t(ready === "noExtension" ? "campus.err.noExtension" : "campus.err.oldExtension")}
          <div className="mt-2"><Suspense fallback={null}><ExtensionGuide needs="0.8.0" onDetected={onExtension} /></Suspense></div></Alert>
      ) : !found ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <label className="block space-y-1 text-sm text-slate-600"><span className="block leading-relaxed">{p.hint[lang]}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} dir="ltr" rows={2} spellCheck={false} className="w-full rounded-xl border border-slate-300 bg-white p-2 text-base text-slate-900" /></label>
          <Button type="submit" disabled={busy}>{t(busy ? "campus.reading" : "campus.read")}</Button>
        </form>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-800">{t("campus.found", { count: found.length })}</p>
          <ul className="max-h-60 space-y-0.5 overflow-y-auto">
            {found.map((i) => (
              <li key={i.externalId}><label className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm hover:bg-slate-50">
                <input type="checkbox" className="h-4 w-4 shrink-0" checked={!skip.has(i.externalId)} onChange={() => setSkip((s) => { const n = new Set(s); if (!n.delete(i.externalId)) n.add(i.externalId); return n; })} />
                <span className="min-w-0 flex-1"><span className="block break-words font-medium text-slate-800"><bdi>{i.title}</bdi></span><span className="block text-xs text-slate-500">{day(i.due)}</span></span>
              </label></li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={found.length === skip.size} onClick={() => void add()}><AppIcon n="plus" /> {t("campus.addAll", { count: found.length - skip.size })}</Button>
            <Button type="button" variant="subtle" onClick={() => setFound(null)}>{t("common.back")}</Button>
          </div>
        </div>
      ))}
      {err && <Alert tone={err === "empty" ? "info" : "error"}>{t(`campus.err.${err}`)}</Alert>}
    </section>
  );
}
