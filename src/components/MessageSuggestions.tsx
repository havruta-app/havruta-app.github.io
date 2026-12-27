/**
 * "Suggestions from messages": dates found in recent course announcements and forum posts, shown with the
 * sentence they came from. The user edits, approves or dismisses each one; nothing reaches the calendar without
 * an approval. The scan runs on the device; "Scan with AI" sends the recent messages to the user's own AI key.
 */
import { Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { extractCandidates, type Candidate, type SourceMsg } from "../calendar/extract";
import { applyAll, classKind, sortOut, type Have } from "../calendar/applyEvent";
import { MAKEUP } from "../algorithms/messageIntent";
import { learn } from "../algorithms/feedback";
import { PERSONAL_KINDS, type PersonalKind } from "../planner/personal";
import { isDemo } from "../demo/mode";
import { htmlText } from "./SafeHtml";
import { MAIL_CACHE } from "../mail/courseMail";
import { Button, Input, Select } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

const DISMISSED = "cal.dismissedSuggestions";
const HINT = "cal.hint.noClasses";
const DAY = 86400;
/** Which kind of class is offered instead. */
const other = (c: Candidate) => { const k = classKind(c.source.snippet) || classKind(c.source.subject); return k && k !== "no" ? k : "other"; };

export function useSourceMessages(days = 45): SourceMsg[] {
  const prefs = useCoursePrefs();
  return useLiveQuery(async () => {
    const from = Date.now() / 1000 - days * DAY;
    const list = await db.discussions.where("modified").above(from).toArray();
    const mail = (await getKV<SourceMsg[]>(MAIL_CACHE, [])).filter((m) => m.created > from && !isHidden(m.courseId, prefs));
    return [...list.filter((d) => !isHidden(d.courseId, prefs)).map((d) => ({ id: d.id, courseId: d.courseId, subject: d.subject, text: htmlText(d.message), created: d.created })), ...mail];
  }, [prefs, days]) ?? [];
}

const restore = async (keys: string[]) => setKV(DISMISSED, (await getKV<string[]>(DISMISSED, [])).filter((k) => !keys.includes(k)));

export function useSuggestions(): { list: Candidate[]; have: Have[]; noClasses: boolean; dismiss: (keys: string[]) => Promise<void> } {
  const msgs = useSourceMessages();
  const dismissed = useLiveQuery(() => getKV<string[]>(DISMISSED, []), []) ?? [];
  const found = useMemo(() => extractCandidates(msgs, { dismissed: new Set(dismissed) }), [msgs, dismissed]);
  const sorted = useLiveQuery(() => sortOut(found), [found]);
  return { list: sorted?.active ?? [], have: sorted?.have ?? [], noClasses: !!sorted?.noClasses, dismiss: async (keys) => setKV(DISMISSED, [...new Set([...await getKV<string[]>(DISMISSED, []), ...keys])].slice(-500)) };
}

/** The steps of one message are one card. */
const cardOf = (c: Candidate) => `${c.courseId} ${c.source.id}`;
/** Tells the calendar's toolbar how many cards wait for an answer. */
export function SuggestionCount({ onCount }: { onCount: (n: number) => void }) {
  const n = new Set(useSuggestions().list.map(cardOf)).size;
  useEffect(() => onCount(n), [n, onCount]);
  return null;
}

export default function MessageSuggestions({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const day = (d: string) => (d ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "numeric" }).format(new Date(`${d}T12:00:00`)) : "");
  const prefs = useCoursePrefs();
  const { list, have, noClasses, dismiss } = useSuggestions();
  const hinted = useLiveQuery(() => getKV<boolean>(HINT, false), []) ?? true;
  const msgs = useSourceMessages();
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const names = new Map(courses.map((c) => [c.id, courseName(c, prefs)]));
  const [edits, setEdits] = useState<Record<string, Partial<Candidate>>>({});
  const [aiItems, setAiItems] = useState<Candidate[]>([]);
  const [ai, setAi] = useState<"idle" | "busy">("idle");
  const rows0 = new Map(list.map((c) => [c.key, c]));
  const rows = [...list, ...aiItems.filter((a) => !list.some((x) => x.key === a.key))].map((c) => ({ ...c, ...(c.optional ? { title: t(`suggest.altTitle.${other(c)}`) } : {}), ...edits[c.key] }));
  /** What is ticked in a card with several steps: everything, except what one may do instead. */
  const [picks, setPicks] = useState<Record<string, boolean>>({}), [open, setOpen] = useState("");
  const cards = [...rows.reduce((m, c) => { const k = cardOf(c); return m.set(k, [...(m.get(k) ?? []), c]); }, new Map<string, Candidate[]>()).values()]
    .map((g) => [...g].sort((a, b) => +!!a.optional - +!!b.optional || +(b.intent === "cancel") - +(a.intent === "cancel")));
  const picked = (c: Candidate) => !!c.date && (picks[c.key] ?? !c.optional);
  const edit = (key: string, p: Partial<Candidate>) => setEdits((e) => ({ ...e, [key]: { ...e[key], ...p } }));

  /** "tomorrow" and "Mon 28.12" read better than a bare date. */
  const near = (d: string) => { const n = Math.round((+new Date(`${d}T12:00:00`) - +new Date(new Date().setHours(12, 0, 0, 0))) / 864e5); return n === 0 ? t("brief.today") : n === 1 ? t("brief.tomorrow") : day(d); };
  const hours = (x: { start: string; end: string }) => `\u2066${x.start}${x.end !== x.start ? `\u2060–\u2060${x.end}` : ""}\u2069`;
  const what = (c: Candidate) => {
    const s = c.slots?.[0], kind = s && t(`suggest.had.${s.kind}`);
    if (c.optional) return t("suggest.do.alt", { kind: t(`suggest.altKind.${other(c)}`), when: `${near(c.date)}, ${hours(c)}` });
    if (c.intent === "cancel") return s ? t("suggest.do.cancelClass", { kind, when: `${near(c.date)} ${hours(s)}` }) : t("suggest.do.cancelNote", { date: near(c.date) });
    if (c.intent === "update" && s) return t("suggest.do.updateClass", { kind, when: near(c.date), what: [t(`cal.change.${c.change!.what}`), c.change!.location, c.change!.what === "time" && `\u2066${c.start}\u2069`].filter(Boolean).join(" · ") });
    if (!c.date) return t("suggest.pickDate");
    if (c.was) { const same = c.was.slice(0, 10) === c.date, at = (d: string, h: string) => (same ? h : `${day(d)}${h !== c.start ? ` ${h}` : ""}`); return t("suggest.do.deadline", { name: c.title, from: at(c.was.slice(0, 10), c.was.slice(11)), to: same ? c.start : `${day(c.date)}${c.was.slice(11) !== c.start ? ` ${c.start}` : ""}` }); }
    return t(`suggest.do.${c.intent === "update" ? "new" : c.intent ?? "new"}`, { date: day(c.date) });
  };

  /** In a card with several steps an added one says what it is and when; alone, its fields are right above. */
  const step = (c: Candidate) => {
    if (c.optional || (c.intent ?? "new") !== "new") return what(c);
    const when = `${near(c.date)}${c.allDay ? "" : c.until ? ` ${t("brief.until")} \u2066${c.start}\u2069` : `, ${hours(c)}`}`;
    return MAKEUP.test(c.source.snippet) ? t("suggest.do.makeup", { when }) : t("suggest.do.named", { title: c.title, when });
  };

  async function approve(raw: Candidate[]) {
    const all = raw.map((x) => (x.intent === "cancel" && !x.slots ? { ...x, title: t("suggest.cancelTitle", { title: x.title }) } : x));
    const r = await applyAll(all.map((c) => ({ c, notes: `${t("suggest.from")}: ${c.source.subject}\n${c.source.snippet}` }))), keys = all.map((c) => c.key), gone = all.filter((c) => (c.intent ?? "new") !== "new").map((c) => c.key);
    setAiItems((x) => x.filter((y) => !keys.includes(y.key)));
    const say = (x: Candidate) => `${x.intent ?? "new"} ${x.kind} ${x.date} ${x.allDay ? "" : x.start}`.trim();
    for (const c of all) { const first = rows0.get(c.key); if (first) void learn({ task: "date", text: c.source.snippet, said: say(first), want: say(c) }); }
    if (gone.length) await dismiss(gone);
    const undo = { label: t("dnd.undo"), run: () => { void r.undo(); if (gone.length) void restore(gone); } };
    if (all.length > 1) return toast(t("suggest.ran", { count: all.length }), 6000, undo);
    const c = all[0], done = r.done[0];
    const said = c.intent === "cancel" ? (done.missing ? "cancelNone" : "cancelled") : c.intent === "update" && !done.missing ? "updated" : c.intent === "move" ? (done.missing ? "added" : "moved") : (c.intent === "extend" || c.target) && !done.missing ? "extended" : "added";
    toast(t(`suggest.${said}`), 6000, undo);
  }

  async function scanAi() {
    setAi("busy");
    try {
      let reply = "";
      const recent = [...msgs].sort((a, b) => b.created - a.created).slice(0, 20);
      if (isDemo()) { await new Promise((r) => setTimeout(r, 600)); reply = "[]"; }
      else {
        const { streamCompletion } = await import("../llm/client");
        const today = new Date().toISOString().slice(0, 10);
        await streamCompletion({
          system: `Today is ${today}. From university course messages, list upcoming dated events and deadlines a student should put in a calendar. Reply ONLY with a JSON array (max 15) of {"msg": message number, "title": short title in the message's language, "kind": "exam"|"homework"|"meeting"|"task", "date": "YYYY-MM-DD", "start": "HH:MM" or "", "end": "HH:MM" or "", "quote": the exact sentence it came from}. Skip past dates. Do not invent dates.`,
          prompt: recent.map((m, i) => `#${i}\nWritten: ${new Date(m.created * 1000).toISOString().slice(0, 10)}\nSubject: ${m.subject}\n${m.text.slice(0, 2500)}`).join("\n\n"),
          onText: (d) => { reply += d; },
        });
        const json = reply.slice(reply.indexOf("["), reply.lastIndexOf("]") + 1);
        const arr = JSON.parse(json || "[]") as { msg: number; title: string; kind: string; date: string; start?: string; end?: string; quote?: string }[];
        reply = JSON.stringify(arr.flatMap((x) => {
          const m = recent[x.msg]; if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || x.date < today) return [];
          const kind = (PERSONAL_KINDS as string[]).includes(x.kind) ? x.kind as PersonalKind : "task";
          const timed = /^\d{2}:\d{2}$/.test(x.start ?? "");
          const key = `${m.courseId}|${x.date}|${timed ? x.start : ""}|${kind}`;
          return [{ key, title: String(x.title ?? "").slice(0, 90), kind, date: x.date, allDay: !timed, until: (timed && kind === "homework") || undefined, start: timed ? x.start : "09:00", end: /^\d{2}:\d{2}$/.test(x.end ?? "") ? x.end : timed ? x.start : "10:00", courseId: m.courseId, source: { id: m.id, subject: m.subject, snippet: String(x.quote ?? "").slice(0, 220) } }];
        }));
      }
      const found = JSON.parse(reply) as Candidate[];
      setAiItems(found);
      toast(found.length ? t("suggest.aiFound", { count: found.length }) : t("suggest.aiNone"));
    } catch (e) {
      toast((e as { code?: string }).code === "NO_KEY" ? t("suggest.noKey") : t("suggest.aiFail"), 4500);
    } finally { setAi("idle"); }
  }

  const fields = (c: Candidate, badge = false) => (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={c.kind} aria-label={t("pitem.kind")} onChange={(e) => edit(c.key, { kind: e.target.value as PersonalKind })} className="!w-auto !py-1 text-sm">
          {PERSONAL_KINDS.map((k) => <option key={k} value={k}>{t(`pitem.k.${k}`)}</option>)}
        </Select>
        <Input value={c.title} aria-label={t("pitem.title")} onChange={(e) => edit(c.key, { title: e.target.value.slice(0, 120) })} className="!w-auto min-w-0 flex-1 !py-1" />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Input type="date" value={c.date} aria-label={t("pitem.date")} onChange={(e) => edit(c.key, { date: e.target.value })} className="!w-auto !py-1" />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={c.allDay} onChange={(e) => edit(c.key, { allDay: e.target.checked })} />{t("pitem.allDay")}</label>
        {c.allDay && c.endDate && <><span aria-hidden>–</span><Input type="date" min={c.date} value={c.endDate} aria-label={t("pitem.lastDay")} onChange={(e) => edit(c.key, { endDate: e.target.value })} className="!w-auto !py-1" /></>}
        {!c.allDay && (c.until || c.kind === "homework") && <label className="flex items-center gap-1.5 text-xs">{t("brief.until")} <Input type="time" value={c.start} aria-label={t("pitem.until")} onChange={(e) => edit(c.key, { start: e.target.value, end: e.target.value })} className="!w-auto !py-1" /></label>}
        {!c.allDay && !(c.until || c.kind === "homework") && <>
          <Input type="time" value={c.start} aria-label={t("pitem.start")} onChange={(e) => edit(c.key, { start: e.target.value })} className="!w-auto !py-1" />
          <span aria-hidden>–</span>
          <Input type="time" value={c.end} aria-label={t("pitem.end")} onChange={(e) => edit(c.key, { end: e.target.value })} className="!w-auto !py-1" />
        </>}
        {badge && <span className="text-xs text-brand-700">{names.get(c.courseId) ?? ""}</span>}
      </div>
    </>
  );
  const drop = (g: Candidate[]) => { for (const c of g) if (c.intent) void learn({ task: "date", text: c.source.snippet, said: `${c.intent} ${c.kind} ${c.date}`, want: "" }); void dismiss(g.map((c) => c.key)); setAiItems((x) => x.filter((y) => !g.some((c) => c.key === y.key))); };
  const link = (c: Candidate) => (c.source.id.startsWith("mail:") ? `#/mail?m=${encodeURIComponent(c.source.id.slice(5))}` : `#/course/${encodeURIComponent(c.courseId)}?tab=forums&d=${encodeURIComponent(c.source.id)}`);

  return (
    <section className="space-y-3 card rounded-2xl bg-white p-4 shadow-sm" aria-label={t("suggest.title")}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-lg font-semibold"><AppIcon n="download" /> {t("suggest.title")}</h2>
        <Button variant="subtle" onClick={() => void scanAi()} disabled={ai === "busy" || !msgs.length}>{ai === "busy" ? t("common.loading") : <><AppIcon n="sparkles" /> {t("suggest.ai")}</>}</Button>
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
      </div>
      <p className="text-xs text-slate-500">{t("suggest.hint")}</p>
      {noClasses && !hinted && <p data-hint className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700"><AppIcon n="info" /><span className="min-w-0 flex-1">{t("suggest.noClasses")} <a href="#/schedule" className="font-medium text-brand-700 underline">{t("suggest.toTimetable")}</a></span><button type="button" aria-label={t("common.close")} onClick={() => void setKV(HINT, true)} className="shrink-0 rounded-lg px-1 text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button></p>}
      {!rows.length ? <p className="py-6 text-center text-sm text-slate-500"><AppIcon n="leaf" /> {t("suggest.none")}</p> : (
        <ul className="space-y-2">
          {cards.map((g) => g.length > 1 ? (
            <li key={g[0].key} data-intent="several" className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <p className="text-sm font-semibold text-slate-900">{names.get(g[0].courseId) ?? ""}</p>
              <ul className="space-y-1">
                {g.map((c) => (
                  <li key={c.key} data-step={c.optional ? "alt" : c.intent ?? "new"}>
                    <div className="flex items-start gap-2 text-sm">
                      <label className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-start gap-2 py-1"><input type="checkbox" className="mt-1 shrink-0" checked={picked(c)} disabled={!c.date} onChange={(e) => setPicks((x) => ({ ...x, [c.key]: e.target.checked }))} /><span className="min-w-0 break-words">{step(c)}</span></label>
                      {!c.slots && <button type="button" aria-expanded={open === c.key || !c.date} aria-label={`${t("pitem.edit")}: ${step(c)}`} onClick={() => setOpen(open === c.key ? "" : c.key)} className="min-h-8 shrink-0 rounded-lg px-1.5 text-slate-600 hover:bg-slate-100"><AppIcon n="pencil" /></button>}
                    </div>
                    {!c.slots && (open === c.key || !c.date) && <div className="space-y-2 pb-2">{fields(c)}</div>}
                    {c.alt && !c.alt.time && <p className="text-xs text-slate-600" data-alt><AppIcon n="info" /> {t("suggest.alt")}: <span dir="auto">{c.alt.quote}</span></p>}
                  </li>
                ))}
              </ul>
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer py-1 font-medium text-slate-700">{t("suggest.source")}: <bdi>{g[0].source.subject}</bdi></summary>
                <blockquote className="border-s-2 border-slate-100 ps-2" dir="auto">{[...new Set(g.map((c) => c.source.snippet).filter(Boolean))].map((x) => <Fragment key={x}>“{x}” </Fragment>)}<a href={link(g[0])} className="font-medium text-slate-700 underline">{t("suggest.openMessage")}</a></blockquote>
              </details>
              <div className="flex flex-wrap gap-2">
                <Button className="!py-1" disabled={!g.some(picked)} onClick={() => void approve(g.filter(picked))}><AppIcon n="check" /> {t("suggest.run", { count: g.filter(picked).length || 1 })}</Button>
                <Button variant="ghost" className="!py-1" onClick={() => drop(g)}>{t("suggest.dismiss")}</Button>
              </div>
            </li>
          ) : g.map((c) => (
            <li key={c.key} data-intent={c.intent ?? "new"} className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              {c.intent && c.intent !== "new" && <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.intent === "cancel" ? "pill-urgent" : c.intent === "move" || c.intent === "update" ? "pill-warn" : "pill-ok"}`}>{t(`suggest.is.${c.intent}`)}</span>
                {c.oldDate && <span className="text-slate-500 line-through">{day(c.oldDate)}</span>}
                {c.was && <span className="text-slate-500 line-through">{day(c.was.slice(0, 10))} <bdi>{c.was.slice(11)}</bdi></span>}
                {c.date ? <span>{day(c.date)}{c.target && <> <bdi>{c.start}</bdi></>}{c.slots && <> · {t(`suggest.kind.${c.slots[0].kind}`)} {hours(c.slots[0])}</>}</span> : <span>{t(c.shift === 7 ? "suggest.nextWeek" : "suggest.putOff")}</span>}
              </p>}
              {!c.slots && fields(c, true)}
              {c.slots && <p className="text-sm font-medium text-slate-900">{names.get(c.courseId) ?? ""}</p>}
              {c.alt && !c.alt.time && <p className="text-xs text-slate-600" data-alt><AppIcon n="info" /> {t("suggest.alt")}: <span dir="auto">{c.alt.quote}</span></p>}
              <blockquote className="border-s-2 border-slate-100 ps-2 text-xs text-slate-600" dir="auto">
                <a href={link(c)} className="font-medium text-slate-700 hover:underline">{c.source.subject}</a>
                {c.source.snippet && <>: “{c.source.snippet}”</>}
              </blockquote>
              <div className="flex flex-wrap gap-2">
                <Button className="!py-1 text-start" disabled={!c.date} onClick={() => void approve([c])}><AppIcon n="check" /> {what(c)}</Button>
                <Button variant="ghost" className="!py-1" onClick={() => drop([c])}>{t("suggest.dismiss")}</Button>
              </div>
            </li>
          )))}
        </ul>
      )}
      {have.length > 0 && <details data-have className="rounded-xl px-1 text-sm text-slate-600">
        <summary className="cursor-pointer py-1 font-medium">{t("suggest.have", { n: have.length })}</summary>
        <ul className="space-y-1 pb-1 text-xs">
          {have.map((x) => <li key={x.key} className="flex items-start gap-1.5"><AppIcon n="check" /><span className="min-w-0 break-words"><bdi>{x.subject}</bdi> · <span className="font-medium text-slate-800">{t(x.state ? `suggest.was.${x.state}` : "suggest.matches", { name: x.name ?? t(`suggest.kind.${x.kind ?? "other"}`) })} · {near(x.date)}{x.time && <> <bdi>{x.time}</bdi></>}</span>{names.get(x.courseId) && <> · {names.get(x.courseId)}</>}</span></li>)}
        </ul>
      </details>}
      {rows.length > 1 && <button type="button" onClick={() => { void dismiss(rows.map((r) => r.key)); setAiItems([]); }} className="text-xs text-slate-500 hover:text-slate-800">{t("suggest.dismissAll")}</button>}
      <p className="text-[11px] text-slate-400"><AppIcon n="lock" /> {t("suggest.privacy")}</p>
    </section>
  );
}
