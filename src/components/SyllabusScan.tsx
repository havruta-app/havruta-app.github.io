/** "Set up from the syllabus": finds it in the course's materials (or takes a file), reads it on the device, shows what was found, and saves only what the student approves. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { isDemo } from "../demo/mode";
import { htmlToText } from "../notes/myFiles";
import { SURE, findSyllabus, type SyllabusSource } from "../study/findSyllabus";
import { safeHref } from "../lib/safe";
import { fixVisualHebrew } from "../study/search";
import { applySyllabus } from "../study/syllabusApply";
import { chosenOf, planSyllabus, readCurrent, type Change, type Plan } from "../study/syllabusDiff";
import { AI_SYSTEM, cleanDraft, isEmptyDraft, parseAiDraft, parseSyllabus, type PartKind, type SyllabusDraft } from "../study/syllabusParse";
import { Modal } from "./Modal";
import { toast } from "./fx";
import { Alert, Button, Input, Select, Textarea } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const KINDS: PartKind[] = ["exam", "homework", "midterm", "lab", "quiz", "project", "attendance", "other"];
const AI_CHARS = 40_000;

export default function SyllabusScan({ courseId, onClose }: { courseId: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState("");
  const [d, setD] = useState<SyllabusDraft | null>(null);
  const [plan, setPlan] = useState<Plan>({ items: {}, gone: [] });
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [cost, setCost] = useState<{ usd: number; known: boolean } | null>(null);
  const [paste, setPaste] = useState("");

  // Compared with the course once, when it is read: a row doesn't disappear while its text is being fixed.
  const present = async (x: SyllabusDraft) => {
    const p = planSyllabus(x, await readCurrent(courseId));
    setPlan(p); setOff(new Set(Object.keys(p.items).filter((k) => p.items[k].off))); setD(x);
  };
  const show = async (raw: string) => { const x = parseSyllabus(raw); await present(x); setText(raw); };
  async function textOf(f: Blob, name: string): Promise<string> {
    if (/\.html?$/i.test(name)) return htmlToText(await f.text());
    const { extract } = await import("../study/extract");
    const x = await extract(f, name), raw = x.pages.map((p) => p.text).join("\n");
    return x.visualHebrew ? fixVisualHebrew(raw) : raw;
  }
  const blank = (raw: string) => raw.replace(/\s/g, "").length < 30;

  // What looks like the syllabus among the course's materials; the sure ones are read right away.
  const [found, setFound] = useState<SyllabusSource[] | null>(null);
  const [from, setFrom] = useState<SyllabusSource | null>(null);
  const turn = useRef(0);
  const load = async (c: SyllabusSource) => {
    if (c.text) return c.text;
    const { loadFile } = await import("./Materials");
    return textOf(await loadFile(courseId, c.file!), c.file!.filename);
  };
  useEffect(() => {
    const my = ++turn.current, live = () => turn.current === my;
    void (async () => {
      const list = findSyllabus(await db.sections.where("courseId").equals(courseId).toArray());
      if (!live()) return;
      setFound(list);
      const sure = list.filter((c) => c.score >= SURE && !c.url).slice(0, 4);
      if (!sure.length) return;
      setBusy("find");
      let best: { c: SyllabusSource; raw: string; n: number } | null = null, failed = 0;
      for (const c of sure) {
        try {
          const raw = await load(c), x = parseSyllabus(raw);
          const n = x.weights.length * 3 + x.exams.length * 2 + x.quotas.length + x.topics.length / 5 + x.staff.length / 2;
          if (!blank(raw) && !isEmptyDraft(x) && (!best || n > best.n)) best = { c, raw, n };
          if (x.weights.length) break; // the grade's makeup is what makes it the syllabus
        } catch { failed++; }
        if (!live()) return;
      }
      if (!live()) return;
      setBusy("");
      if (best) { setFrom(best.c); await show(best.raw); } else if (failed) setErr(t("scan.foundFail"));
    })().catch(() => { if (live()) { setFound([]); setBusy(""); } });
    return () => { turn.current++; };
  }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function choose(c: SyllabusSource) {
    turn.current++; setErr(""); setBusy("read");
    try {
      const raw = await load(c);
      if (blank(raw)) { setErr(t("scan.noText")); return; }
      setFrom(c); await show(raw);
    } catch (e) { setErr(t((e as Error).message === "TOO_BIG" ? "scan.tooBig" : "scan.foundFail")); } finally { setBusy(""); }
  }

  async function read(f: File) {
    turn.current++; setErr(""); setBusy("read");
    try {
      const raw = await textOf(f, f.name);
      if (blank(raw)) { setErr(t("scan.noText")); return; }
      setFrom(null); await show(raw);
    } catch (e) { setErr(t((e as Error).message === "TOO_BIG" ? "scan.tooBig" : "scan.fail")); } finally { setBusy(""); }
  }
  // Price of the optional AI pass, shown before anything is sent. Only when a key is set.
  useEffect(() => {
    let live = true;
    setCost(null);
    if (!text || isDemo()) return;
    void (async () => {
      const [{ estimateChatCost, getLlmSettings, keyName }, { vault }] = await Promise.all([import("../llm/client"), import("../crypto/vault")]);
      if (!vault.isUnlocked() || !(await vault.get(keyName((await getLlmSettings()).provider)))) return;
      const c = await estimateChatCost({ system: AI_SYSTEM, turns: [{ role: "user", text: text.slice(0, AI_CHARS) }] }, 1200);
      if (live) setCost(c);
    })().catch(() => {});
    return () => { live = false; };
  }, [text]);
  async function refine() {
    setBusy("ai"); setErr("");
    try {
      const { streamCompletion } = await import("../llm/client");
      let out = "";
      await streamCompletion({ system: AI_SYSTEM, prompt: text.slice(0, AI_CHARS), onText: (x) => { out += x; } });
      const next = parseAiDraft(out);
      if (!next || isEmptyDraft(next)) setErr(t("scan.aiFail")); else await present(next);
    } catch { setErr(t("scan.aiFail")); } finally { setBusy(""); }
  }

  const has = (k: string) => !off.has(k);
  const flip = (k: string) => setOff((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const now = (k: string): Change => plan.items[k] ?? { state: "new" };
  const see = (k: string) => now(k).state !== "same";
  const badge = (k: string) => { const up = now(k).state === "update"; return <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${up ? "bg-sky-50 text-sky-900" : "bg-emerald-50 text-emerald-800"}`}>{t(up ? "scan.isUpdate" : "scan.isNew")}</span>; };
  /** What is there now, next to what will be. */
  const was = (k: string) => {
    const w = now(k).was; if (!w) return null;
    const text = w.pct !== undefined ? `${w.pct}%${w.magen ? ` ${t("scan.magenShort")}` : ""}` : w.min !== undefined ? String(w.min) : w.date ? `${new Date(`${w.date}T12:00`).toLocaleDateString(i18n.language === "he" ? "he-IL" : "en-GB")}${w.time ? ` ${w.time}` : ""}` : rule(w);
    return text ? <span className="text-xs text-slate-500">{t("scan.was", { was: text })}</span> : null;
  };
  const rule = (q: { required?: number; total?: number; dropLowest?: number }) => q.required ? (q.total ? t("scan.quotaOf", { required: q.required, total: q.total }) : t("scan.quotaBest", { count: q.required })) : q.dropLowest ? t("scan.quotaDrop", { count: q.dropLowest }) : "";
  const detail = (p: SyllabusDraft["staff"][number], k: "email" | "hours" | "room" | "zoom" | "role") => k === "zoom" ? "" : p[k] ?? "";
  const box = (k: string, label: string) => <><input type="checkbox" checked={has(k)} onChange={() => flip(k)} aria-label={label} className="h-4 w-4 shrink-0" />{badge(k)}</>;
  const set = (p: Partial<SyllabusDraft>) => setD((x) => (x ? { ...x, ...p } : x));
  const at = <T,>(list: T[], i: number, p: Partial<T>) => list.map((x, k) => (k === i ? { ...x, ...p } : x));
  async function apply() {
    if (!d) return;
    const chosen = cleanDraft(chosenOf(d, plan, has));
    setBusy("save");
    try {
      const skipped = await applySyllabus(courseId, chosen, (term) => t(`scan.moed.${term}`));
      toast(skipped.length ? t("scan.savedExcept", { list: skipped.map((k) => t(`scan.kinds.${k}`)).join(", ") }) : t("scan.saved"), skipped.length ? 7000 : undefined); onClose();
    } catch { setErr(t("scan.saveFail")); setBusy(""); }
  }
  const sum = d ? d.weights.reduce((n, w, i) => n + (has(`w${i}`) || !see(`w${i}`) ? w.pct : now(`w${i}`).was?.pct ?? 0), 0) : 0;
  const keys = Object.keys(plan.items), same = keys.filter((k) => !see(k)).length, any = (p: string) => keys.some((k) => k.replace(/\d+$/, "") === p && see(k));
  const row = "flex flex-wrap items-center gap-2 text-sm", h3 = "text-xs font-semibold text-slate-600";
  return (
    <Modal wide title={<><AppIcon n="file" /> {t("scan.title")}</>} onClose={onClose}>
      {!d ? (
        <>
          <p className="text-sm text-slate-600">{t("scan.intro")}</p>
          {busy === "find" && <p role="status" className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800"><span className="animate-pulse"><AppIcon n="search" /></span> {t("scan.finding")}</p>}
          {found && found.length > 0 && busy !== "find" && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="book" /> {t("scan.inCourse")}</h3>
            <ul className="space-y-1.5">{found.map((c) => {
              const body = <><AppIcon n={c.url ? "link" : "file"} /> <span className="min-w-0 flex-1 text-start"><bdi className="block break-words font-medium">{c.title}</bdi>{c.where && <bdi className="block break-words text-xs text-slate-500">{c.where}</bdi>}</span></>;
              const cls = "flex min-h-11 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-60";
              const href = c.url && safeHref(c.url, { allowHttp: true });
              return <li key={c.id}>{c.url ? href && <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{body}<span className="shrink-0 text-xs text-slate-500">{t("scan.openIt")}</span></a>
                : <button type="button" disabled={!!busy} onClick={() => void choose(c)} className={cls}>{body}</button>}</li>;
            })}</ul></section>}
          {found && !found.length && <p className="text-xs text-slate-500">{t("scan.notFound")}</p>}
          <label className="block cursor-pointer rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void read(f); }}>
            {busy === "read" ? t("scan.reading") : <><AppIcon n="download" /> {t("scan.drop")}</>}
            <input type="file" accept=".pdf,.docx,.txt" disabled={busy === "read"} className="mx-auto mt-3 block max-w-full text-xs" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void read(f); }} />
          </label>
          <details className="text-sm"><summary className="cursor-pointer text-slate-600">{t("scan.paste")}</summary>
            <Textarea rows={6} dir="auto" value={paste} onChange={(e) => setPaste(e.target.value)} aria-label={t("scan.paste")} className="mt-2" />
            <Button variant="subtle" className="mt-2" disabled={paste.trim().length < 10} onClick={() => { turn.current++; setBusy(""); setFrom(null); void show(paste); }}>{t("scan.scanText")}</Button>
          </details>
          <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("scan.privacy")}</p>
        </>
      ) : (
        <>
          {from && <p data-testid="scan-from" className="flex flex-wrap items-center gap-x-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><AppIcon n="check" /> {t("scan.foundIn")} <bdi className="min-w-0 break-words font-semibold">{from.title}</bdi>{from.where && <bdi className="text-xs">({from.where})</bdi>}</p>}
          {isEmptyDraft(d) ? <Alert tone="warn">{t("scan.nothing")}</Alert> : same === keys.length ? <Alert tone="success">{t("scan.allSame")}</Alert>
            : <p className="text-sm text-slate-600">{t("scan.review")}{same > 0 && <span className="block text-xs text-slate-500" data-testid="scan-same"><AppIcon n="check" /> {t("scan.hidden", { count: same })}</span>}</p>}
          {any("s") && <section className="space-y-2" data-testid="scan-staff"><h3 className={h3}><AppIcon n="cap" /> {t("scan.staff")}</h3>
            {d.staff.map((p, i) => { const k = `s${i}`, c = now(k); return see(k) && <label key={k} className="flex items-start gap-2 text-sm"><span className="flex shrink-0 items-center gap-2 pt-0.5">{box(k, c.who ?? p.name)}</span>
              <span className="min-w-0 break-words"><bdi className="font-medium">{c.who ?? p.name}</bdi>{c.adds
                ? <>: {c.adds.map((a, n) => <span key={a}>{n > 0 && ", "}<span className="font-medium text-emerald-800">+ {t(`scan.adds.${a}`)}</span>{detail(p, a) && <> (<bdi>{detail(p, a)}</bdi>)</>}</span>)}</>
                : [p.role, p.email, p.hours, p.room].filter(Boolean).map((x) => <span key={x}> · <bdi>{x}</bdi></span>)}
                {c.unsure && <span className="block text-xs text-amber-800">{t("scan.unsure")}</span>}</span></label>; })}</section>}
          {any("w") && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="scale" /> {t("scan.weights")} <span className={sum === 100 ? "text-emerald-700" : "text-amber-800"}>· {t("scan.sum", { sum })}</span></h3>
            {d.weights.map((w, i) => see(`w${i}`) && <div key={i} className={row}>{box(`w${i}`, w.name)}
              <Input value={w.name} maxLength={80} dir="auto" aria-label={t("scan.name")} className="!w-auto min-w-40 flex-1 !py-1" onChange={(e) => set({ weights: at(d.weights, i, { name: e.target.value }) })} />
              <Select value={w.kind} aria-label={t("scan.kind")} className="!w-auto !py-1" onChange={(e) => set({ weights: at(d.weights, i, { kind: e.target.value as PartKind }) })}>{KINDS.map((k) => <option key={k} value={k}>{t(`scan.kinds.${k}`)}</option>)}</Select>
              <label className="flex items-center gap-1"><Input type="number" min={1} max={100} value={w.pct || ""} aria-label={t("scan.pct")} className="!w-20 !py-1 text-center" onChange={(e) => set({ weights: at(d.weights, i, { pct: Number(e.target.value) }) })} />%</label>
              {w.kind !== "exam" && <label className="flex items-center gap-1.5"><input type="checkbox" checked={w.magen ?? (d.magen && w.kind === "homework")} onChange={(e) => set({ weights: at(d.weights, i, { magen: e.target.checked }) })} />{t("scan.magenShort")}</label>}{was(`w${i}`)}</div>)}
            {plan.gone.length > 0 && <p className="text-xs text-amber-800">{t("scan.gone", { list: plan.gone.map((g) => (i18n.exists(`scheme.kind.${g}`) ? t(`scheme.kind.${g}`) : g)).join(", ") })}</p>}</section>}
          {(any("magen") || any("min") || any("minhw") || any("q")) && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="ruler" /> {t("scan.rules")}</h3>
            {any("magen") && <label className="flex items-center gap-2 text-sm">{box("magen", t("scan.magen"))}{t("scan.magen")}</label>}
            {any("min") && <div className={row}>{box("min", t("scan.min"))}{t("scan.min")} <Input type="number" min={1} max={100} value={d.minExam || ""} aria-label={t("scan.min")} className="!w-20 !py-1 text-center" onChange={(e) => set({ minExam: Number(e.target.value) })} />{was("min")}</div>}
            {any("minhw") && <label className={row}>{box("minhw", t("scan.minHw"))}<span>{t("scan.minHw")}: <b className="tabular-nums">{d.minHomework}</b></span>{was("minhw")}<span className="text-xs text-slate-500">{t("scan.minHwNote")}</span></label>}
            {d.quotas.map((q, i) => see(`q${i}`) && <label key={i} className={row}>{box(`q${i}`, t(`scan.kinds.${q.kind}`))}<span>{t(`scan.kinds.${q.kind}`)}: {rule(q)}</span>{was(`q${i}`)}</label>)}</section>}
          {any("e") && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="calendar" /> {t("scan.exams")}</h3>
            {d.exams.map((e, i) => { const c = now(`e${i}`); return see(`e${i}`) && <div key={i} className={row}>{box(`e${i}`, t(`scan.moed.${e.term}`))}{t(`scan.moed.${e.term}`)}
              <Input type="date" value={e.date} aria-label={t("scan.date")} className="!w-auto !py-1" onChange={(ev) => set({ exams: at(d.exams, i, { date: ev.target.value }) })} />
              <Input type="time" value={e.time ?? ""} aria-label={t("scan.time")} className="!w-auto !py-1" onChange={(ev) => set({ exams: at(d.exams, i, { time: ev.target.value || undefined }) })} />{was(`e${i}`)}
              {c.off && <span className="w-full text-xs text-amber-800">{t(c.state === "update" ? "scan.keepDate" : "scan.past")}</span>}</div>; })}</section>}
          {any("t") && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="compass" /> {t("scan.topics", { count: d.topics.filter((_, i) => see(`t${i}`)).length })}</h3>
            <ul className="max-h-48 space-y-1 overflow-y-auto">{d.topics.map((x, i) => see(`t${i}`) && <li key={i} className="flex items-center gap-2 text-sm">{box(`t${i}`, x)}<Input value={x} maxLength={120} dir="auto" aria-label={t("scan.topic")} className="!py-1" onChange={(e) => set({ topics: d.topics.map((y, k) => (k === i ? e.target.value : y)) })} /></li>)}</ul></section>}
          {any("b") && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="book" /> {t("scan.books")}</h3>
            {d.books.map((b, i) => see(`b${i}`) && <label key={i} className="flex items-start gap-2 text-sm"><span className="flex shrink-0 items-center gap-2 pt-0.5">{box(`b${i}`, b)}</span><bdi className="min-w-0 break-words">{b}</bdi></label>)}</section>}
          {any("l") && <section className="space-y-1.5"><h3 className={h3}><AppIcon n="link" /> {t("scan.links")}</h3>
            {d.links.map((l, i) => see(`l${i}`) && <label key={i} className="flex items-center gap-2 text-sm">{box(`l${i}`, l.title)}<span className="min-w-0 truncate"><bdi>{l.title}</bdi> <bdi dir="ltr" className="text-xs text-slate-500">{new URL(l.url).hostname}</bdi></span></label>)}</section>}
          {cost && <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <Button variant="subtle" disabled={!!busy} onClick={() => void refine()}>{busy === "ai" ? t("common.loading") : <><AppIcon n="sparkles" /> {t("scan.refine")}</>}</Button>
            <span className="min-w-0 flex-1">{cost.known ? t("scan.cost", { usd: cost.usd < 0.01 ? "0.01" : cost.usd.toFixed(2) }) : t("scan.costUnknown")}</span></div>}
          <div className="flex flex-wrap gap-2">
            {same < keys.length && <Button disabled={!!busy || !keys.some((k) => see(k) && has(k))} onClick={() => void apply()}><AppIcon n="check" /> {t("scan.apply")}</Button>}
            <Button variant="ghost" onClick={() => { setD(null); setText(""); setFrom(null); }}>{t("scan.other")}</Button>
          </div>
        </>
      )}
      {err && <Alert tone="error">{err}</Alert>}
    </Modal>
  );
}
