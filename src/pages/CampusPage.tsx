/** The extras for the student's own university: links, past grade statistics, deadlines from other systems, and how fresh the data is. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CAMPUS_IDS, type CampusId, type CampusManifest, type CampusPack, type ExternalPortal } from "../campus/types";
import { loadPack } from "../campus/registry";
import { loadManifest } from "../campus/data";
import { useCampuses } from "../campus/useCampuses";
import CourseHistogramCard from "../campus/CourseHistogramCard";
import { loadHistograms, rowsFor } from "../campus/data";
import { disconnectPortal, fetchPortal, portalAddress, PortalFail, portalsReady, portalStates, removePortalItems, savePortal, applyRefresh, savePortalItems, type PortalError, type PortalItem, type PortalState } from "../campus/portals";
import { detectExtension } from "../moodle/extension";
import { isDemo } from "../demo/mode";
import { ISSUES_URL } from "../components/StuckHelp";
import { Alert, Button, Card, Input, PageTitle } from "../components/ui";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import { toast } from "../components/fx";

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
  if (failed) return <Alert tone="error">{t("campus.loadFailed")}</Alert>;
  if (!pack) return null;
  const name = pack.displayName[lang];
  const day = status?.lastSuccessAt && new Date(status.lastSuccessAt).toLocaleDateString(i18n.language, { dateStyle: "medium" });
  const report = `${ISSUES_URL}?${new URLSearchParams({ labels: `campus-pack-drift,${id}`, title: `[campus] ${id}: something changed`, body: `Campus: ${id}\nWhat changed or stopped working:\n\n(Please don't include personal details, grades or passwords.)` })}`;
  return (
    <div className="space-y-4" data-campus={id}>
      <Card className="space-y-3">
        <h2 className="font-bold text-slate-900">{name}</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {pack.campusShortcuts.map((s) => {
            const inside = s.url.startsWith("#");
            return (
              <li key={s.id}><a href={s.url} {...(inside ? {} : { target: "_blank", rel: "noopener noreferrer" })} className="flex h-full min-h-12 items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-slate-300 hover:bg-slate-50">
                <IconBadge n={s.icon} tone="teal" size={32} />
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{s.label[lang]}</span>{s.note && <span className="block text-xs leading-relaxed text-slate-500">{s.note[lang]}</span>}</span>
                {!inside && <span className="text-slate-400"><AppIcon n="external" /></span>}
              </a></li>
            );
          })}
        </ul>
      </Card>
      <Stats pack={pack} />
      <Card className="space-y-4">
        <div>
          <h2 className="font-bold text-slate-900">{t("campus.connect", { name })}</h2>
          <p className="text-sm leading-relaxed text-slate-600">{t("campus.connectHint")}</p>
        </div>
        {pack.externalPortals.map((p) => <Portal key={p.source} p={p} lang={lang} />)}
      </Card>
      <p className="px-1 text-xs leading-relaxed text-slate-500">
        {status?.status === "ok" && day && <>{t("campus.fresh", { date: day })} · </>}
        {status?.status === "stale" && <>{t("campus.stale", { date: day || "—" })} · </>}
        <a href={report} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">{t("campus.report")}</a>
      </p>
    </div>
  );
}

function Stats({ pack }: { pack: CampusPack }) {
  const { t } = useTranslation();
  const [q, setQ] = useState(""), [code, setCode] = useState(""), [miss, setMiss] = useState(false);
  async function find() {
    const c = q.replace(/\D/g, "");
    setCode(c);
    try { const h = await loadHistograms(pack.institutionId); setMiss(!h || !rowsFor(h, c).length); } catch { setMiss(true); }
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-bold text-slate-900">{t("campus.histogram")}</h2>
      {!pack.histogramLoader ? <p className="text-sm leading-relaxed text-slate-600">{t("campus.noStats")}</p> : <>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} inputMode="numeric" dir="ltr" placeholder={pack.institutionId === "tau" ? "0368-2160" : "02340218"} aria-label={t("campus.courseCode")} className="min-w-0 flex-1" />
          <Button type="submit" disabled={q.replace(/\D/g, "").length < 5}><AppIcon n="search" /> {t("campus.find")}</Button>
        </form>
        {code && (miss ? <p className="text-sm text-slate-600" role="status">{t("campus.noCourse")}</p> : <CourseHistogramCard campus={pack.institutionId} code={code} bare untitled />)}
      </>}
    </Card>
  );
}

function Portal({ p, lang }: { p: ExternalPortal; lang: "he" | "en" }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<PortalState | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(p.example);
  const [found, setFound] = useState<PortalItem[] | null>(null), [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false), [err, setErr] = useState<PortalError | "address" | "partial" | "">("");
  const [ready, setReady] = useState(portalsReady());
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
        <Alert>{t(ready === "noExtension" ? "campus.err.noExtension" : "campus.err.oldExtension")} <a href="#/connect" className="font-medium underline">{t("campus.getExtension")}</a></Alert>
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
