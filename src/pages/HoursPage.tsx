/** Scholarship and volunteering hours (#/hours): programs, a quick log, and a monthly report for the coordinator. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../db/db";
import { downloadText, toCsv } from "../lib/csv";
import { defaultDue, hoursText, listEntries, listPrograms, minutesBetween, monthsOf, parseHours, PRESETS, progress, removeEntry, removeProgram, saveEntry, saveProgram, type Entry, type Program } from "../life/hours";
import { Button, Card, Field, Input, Select, PageTitle } from "../components/ui";
import { toast } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";

/** Columns a phone has no room for; the printed page and the Excel file have them all. */
const NARROW = "hidden sm:table-cell print:table-cell";
const today = () => new Date().toLocaleDateString("en-CA");

export default function HoursPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "he" ? "he-IL" : "en-GB";
  const programs = useLiveQuery(listPrograms, []), entries = useLiveQuery(listEntries, []) ?? [];
  const sessions = useLiveQuery(() => db.studySessions.where("start").above(Date.now() - 30 * 86400_000).reverse().sortBy("start"), []) ?? [];
  const [picked, setPicked] = useState(""), [adding, setAdding] = useState(false);
  if (!programs) return null;
  const p = programs.find((x) => x.id === picked) ?? programs[0];
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="no-print">
        <PageTitle n="heart" tone="rose">{t("hours.title")}</PageTitle>
        <p className="mt-1 text-sm text-slate-600">{t("hours.intro")}</p>
      </div>
      {programs.length > 0 && <div className="no-print flex flex-wrap gap-2" role="tablist" aria-label={t("hours.programs")}>
        {programs.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === p?.id && !adding} onClick={() => { setPicked(x.id); setAdding(false); }} className={`min-h-10 max-w-full truncate rounded-full px-4 text-sm font-medium ${x.id === p?.id && !adding ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>{x.name}</button>)}
        <button type="button" onClick={() => setAdding(true)} className="min-h-10 rounded-full px-3 text-sm text-brand-700 hover:bg-brand-50"><AppIcon n="plus" /> {t("hours.add")}</button>
      </div>}
      {(adding || !p) && <NewProgram onSave={(x) => { setPicked(x.id); setAdding(false); }} onCancel={p ? () => setAdding(false) : undefined} />}
      {p && !adding && <ProgramView key={p.id} p={p} entries={entries.filter((e) => e.p === p.id)} lang={lang}
        focus={sessions.filter((s) => s.minutes >= 5 && !entries.some((e) => e.sid === s.id))} />}
      <p className="no-print text-xs text-slate-500"><AppIcon n="lock" /> {t("hours.privacy")}</p>
    </div>
  );
}

function NewProgram({ onSave, onCancel }: { onSave: (p: Program) => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(""), [target, setTarget] = useState("120"), [due, setDue] = useState(defaultDue);
  const n = Number(target), ok = name.trim() && n >= 1 && n <= 2000;
  return (
    <Card className="no-print space-y-4">
      <h2 className="font-semibold">{t("hours.newTitle")}</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{PRESETS.map((x) => (
        <button key={x.id} type="button" onClick={() => { setName(t(`hours.presets.${x.id}`)); setTarget(String(x.target)); }} aria-pressed={name === t(`hours.presets.${x.id}`) && n === x.target}
          className={`flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-start text-sm ring-1 ${name === t(`hours.presets.${x.id}`) && n === x.target ? "bg-brand-50 ring-brand-600" : "ring-slate-200 hover:bg-slate-50"}`}><span>{t(`hours.presets.${x.id}`)}</span><b>{t("hours.h", { n: x.target })}</b></button>))}</div>
      <form className="grid grid-cols-1 gap-3 sm:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); if (!ok) return; const p: Program = { id: crypto.randomUUID(), name: name.trim(), target: n, due: due || undefined, createdAt: Date.now() }; await saveProgram(p); onSave(p); }}>
        <Field label={t("hours.name")}><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t("hours.target")}><Input type="number" min={1} max={2000} value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
        <Field label={t("hours.due")}><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <div className="flex gap-2 sm:col-span-3"><Button type="submit" disabled={!ok}>{t("hours.create")}</Button>{onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{t("common.cancel")}</Button>}</div>
      </form>
      <p className="text-xs text-slate-500">{t("hours.check")}</p>
    </Card>
  );
}

export function Ring({ pct, size = 112 }: { pct: number; size?: number }) {
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" aria-hidden><circle cx="18" cy="18" r="15.5" className="fill-none stroke-slate-100" strokeWidth="3.5" /><circle cx="18" cy="18" r="15.5" className="fill-none stroke-emerald-500" strokeWidth="3.5" strokeLinecap="round" pathLength={100} strokeDasharray={`${pct} 100`} opacity={pct ? 1 : 0} /></svg>
      <b className="absolute tabular-nums" style={{ fontSize: size / 5 }}>{pct}%</b>
    </span>
  );
}

function ProgramView({ p, entries, lang, focus }: { p: Program; entries: Entry[]; lang: string; focus: { id: string; start: number; minutes: number }[] }) {
  const { t } = useTranslation();
  const g = progress(p, entries), months = monthsOf(entries);
  const [date, setDate] = useState(today), [from, setFrom] = useState(""), [to, setTo] = useState(""), [dur, setDur] = useState(""), [what, setWhat] = useState(""), [who, setWho] = useState("");
  const [picked, setMonth] = useState("");
  const min = minutesBetween(from, to) ?? parseHours(dur);
  const month = months.includes(picked) ? picked : months[0] ?? "";
  const rows = entries.filter((e) => e.date.startsWith(month)).slice().reverse();
  const total = rows.reduce((n, e) => n + e.min, 0);
  const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "numeric" });
  const monthName = (m: string) => (m ? new Date(`${m}-15T12:00`).toLocaleDateString(lang, { month: "long", year: "numeric" }) : "");
  const name = useLiveQuery(() => getKV<string>("settings.displayName", ""), []) ?? "";
  const head = [t("hours.date"), t("hours.from"), t("hours.to"), t("hours.hours"), t("hours.what"), t("hours.who")];
  const undo = (e: Entry) => { void removeEntry(e.id); toast(t("hours.removed"), 6000, { label: t("hours.undo"), run: () => void saveEntry(e) }); };
  return (
    <>
      <div data-testid="hours-progress"><Card className="no-print flex flex-wrap items-center gap-4">
        <Ring pct={g.pct} />
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="break-words text-lg font-bold">{p.name}</h2>
          <p className="text-sm text-slate-700"><bdi dir="ltr" className="font-semibold tabular-nums">{hoursText(g.done)} / {p.target}</bdi> {t("hours.unit")}</p>
          <p className={`text-sm ${g.late ? "text-red-700" : "text-slate-600"}`}>{!g.left ? <><AppIcon n="party" /> {t("hours.finished")}</> : g.late ? t("hours.late", { h: hoursText(g.left) }) : g.pace !== null ? t("hours.pace", { h: g.pace, date: new Date(`${p.due}T12:00`).toLocaleDateString(lang, { day: "numeric", month: "long" }) }) : t("hours.left", { h: hoursText(g.left) })}</p>
          <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => { if (confirm(t("hours.removeProgramQ", { name: p.name }))) void removeProgram(p.id); }}>{t("hours.removeProgram")}</button>
        </div>
      </Card></div>
      <Card className="no-print space-y-3">
        <h2 className="font-semibold"><AppIcon n="plus" /> {t("hours.log")}</h2>
        <form className="grid grid-cols-2 gap-3 sm:grid-cols-4" onSubmit={async (e) => {
          e.preventDefault(); if (!min || !date || !what.trim()) return;
          await saveEntry({ id: crypto.randomUUID(), p: p.id, date, min, ...(minutesBetween(from, to) ? { from, to } : {}), what: what.trim(), who: who.trim() || undefined });
          setFrom(""); setTo(""); setDur(""); setWhat(""); toast(t("hours.saved"));
        }}>
          <Field label={t("hours.date")}><Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label={t("hours.from")}><Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label={t("hours.to")}><Input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label={t("hours.orHours")}><Input inputMode="decimal" placeholder="2:30" value={minutesBetween(from, to) ? hoursText(min!) : dur} disabled={!!minutesBetween(from, to)} onChange={(e) => setDur(e.target.value)} /></Field>
          <div className="col-span-2"><Field label={t("hours.what")}><Input value={what} maxLength={200} required onChange={(e) => setWhat(e.target.value)} placeholder={t("hours.whatPh")} /></Field></div>
          <div className="col-span-2"><Field label={t("hours.who")}><Input value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></Field></div>
          <div className="col-span-2"><Button type="submit" disabled={!min || !date || !what.trim()}>{t("hours.save")}</Button></div>
        </form>
        {focus.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-medium text-brand-700"><AppIcon n="timer" /> {t("hours.fromFocus")}</summary>
          <ul className="mt-2 divide-y divide-slate-100">{focus.slice(0, 8).map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-1.5"><span className="min-w-0 flex-1">{day(new Date(s.start).toLocaleDateString("en-CA"))} · {t("hours.h", { n: hoursText(s.minutes) })}</span>
              <Button variant="subtle" onClick={async () => { await saveEntry({ id: `focus-${s.id}`, p: p.id, date: new Date(s.start).toLocaleDateString("en-CA"), min: s.minutes, what: what.trim() || t("hours.focusWhat"), who: who.trim() || undefined, sid: s.id }); toast(t("hours.saved")); }}><AppIcon n="plus" /> {t("hours.logThis")}</Button></li>))}</ul></details>}
      </Card>
      {entries.length > 0 && <Card className="print-plain space-y-3">
        <div className="no-print flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-semibold"><AppIcon n="file" /> {t("hours.report")}</h2>
          <Select aria-label={t("hours.month")} value={month} onChange={(e) => setMonth(e.target.value)} className="!w-auto">{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</Select>
        </div>
        <div className="hidden print:block"><h1 className="text-xl font-bold">{t("hours.reportTitle", { name: p.name })}</h1><p>{monthName(month)}{name && ` · ${name}`}</p></div>
        <div className="relative overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-xs text-slate-600">{head.map((h, i) => <th key={i} scope="col" className={`px-1.5 py-1.5 text-start font-medium ${i === 1 || i === 2 || i === 5 ? NARROW : ""}`}>{h}</th>)}<th className="no-print"><span className="sr-only">{t("hours.remove")}</span></th></tr></thead>
          <tbody>{rows.map((e) => (
            <tr key={e.id} className="border-b border-slate-100"><td className="whitespace-nowrap px-1.5 py-2">{day(e.date)}</td><td className={`px-1.5 py-2 tabular-nums ${NARROW}`}>{e.from ?? ""}</td><td className={`px-1.5 py-2 tabular-nums ${NARROW}`}>{e.to ?? ""}</td><td className="px-1.5 py-2 font-semibold tabular-nums">{hoursText(e.min)}</td><td className="px-1.5 py-2" dir="auto">{e.what}</td><td className={`px-1.5 py-2 ${NARROW}`} dir="auto">{e.who ?? ""}</td>
              <td className="no-print"><button type="button" aria-label={`${t("hours.remove")}: ${e.what}`} onClick={() => undo(e)} className="min-h-8 min-w-8 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"><AppIcon n="x" /></button></td></tr>))}</tbody>
          <tfoot><tr className="font-bold"><td className="px-1.5 py-2">{t("hours.total")}</td><td className={NARROW} /><td className={NARROW} /><td className="px-1.5 py-2 tabular-nums">{hoursText(total)}</td><td /><td className={NARROW} /><td className="no-print" /></tr></tfoot>
        </table></div>
        <p className="hidden pt-8 print:block">{t("hours.sign")}: ____________________</p>
        <div className="no-print flex flex-wrap gap-2">
          <Button variant="subtle" onClick={() => window.print()}><AppIcon n="printer" /> {t("hours.print")}</Button>
          <Button variant="subtle" onClick={() => downloadText(`havruta-hours-${month}.csv`, toCsv([head, ...rows.map((e) => [e.date, e.from ?? "", e.to ?? "", Number(hoursText(e.min)), e.what, e.who ?? ""]), [t("hours.total"), "", "", Number(hoursText(total)), "", ""]]))}><AppIcon n="download" /> {t("hours.csv")}</Button>
        </div>
      </Card>}
    </>
  );
}
