/**
 * "Suggestions from messages": dates found in recent course announcements and forum posts, shown with the
 * sentence they came from. The user edits, approves or dismisses each one; nothing reaches the calendar without
 * an approval. The scan runs on the device; "Scan with AI" sends the recent messages to the user's own AI key.
 */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { extractCandidates, knownKey, type Candidate, type SourceMsg } from "../calendar/extract";
import { applyEvent, withTargets } from "../calendar/applyEvent";
import { learn } from "../algorithms/feedback";
import { PERSONAL_KINDS, type PersonalKind } from "../planner/personal";
import { isDemo } from "../demo/mode";
import { htmlText } from "./SafeHtml";
import { MAIL_CACHE } from "../mail/courseMail";
import { Button, Input, Select } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

const DISMISSED = "cal.dismissedSuggestions";
const DAY = 86400;

export function useSourceMessages(days = 45): SourceMsg[] {
  const prefs = useCoursePrefs();
  return useLiveQuery(async () => {
    const from = Date.now() / 1000 - days * DAY;
    const list = await db.discussions.where("modified").above(from).toArray();
    const mail = (await getKV<SourceMsg[]>(MAIL_CACHE, [])).filter((m) => m.created > from && !isHidden(m.courseId, prefs));
    return [...list.filter((d) => !isHidden(d.courseId, prefs)).map((d) => ({ id: d.id, courseId: d.courseId, subject: d.subject, text: htmlText(d.message), created: d.created })), ...mail];
  }, [prefs, days]) ?? [];
}

const restore = async (key: string) => setKV(DISMISSED, (await getKV<string[]>(DISMISSED, [])).filter((k) => k !== key));

export function useSuggestions(): { list: Candidate[]; dismiss: (keys: string[]) => Promise<void> } {
  const msgs = useSourceMessages();
  const dismissed = useLiveQuery(() => getKV<string[]>(DISMISSED, []), []) ?? [];
  const known = useLiveQuery(async () => new Set((await db.plannerItems.toArray()).filter((p) => !p.deleted).map((p) => knownKey(p.courseId, p.due, p.allDay, p.kind))), []) ?? new Set<string>();
  const found = useMemo(() => extractCandidates(msgs, { known, dismissed: new Set(dismissed) }), [msgs, known, dismissed]);
  const list = useLiveQuery(() => withTargets(found), [found]) ?? [];
  return { list, dismiss: async (keys) => setKV(DISMISSED, [...new Set([...dismissed, ...keys])].slice(-500)) };
}

export default function MessageSuggestions({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const day = (d: string) => (d ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "numeric" }).format(new Date(`${d}T12:00:00`)) : "");
  const prefs = useCoursePrefs();
  const { list, dismiss } = useSuggestions();
  const msgs = useSourceMessages();
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const names = new Map(courses.map((c) => [c.id, courseName(c, prefs)]));
  const [edits, setEdits] = useState<Record<string, Partial<Candidate>>>({});
  const [aiItems, setAiItems] = useState<Candidate[]>([]);
  const [ai, setAi] = useState<"idle" | "busy">("idle");
  const rows = [...list, ...aiItems.filter((a) => !list.some((x) => x.key === a.key))].map((c) => ({ ...c, ...edits[c.key] }));
  const edit = (key: string, p: Partial<Candidate>) => setEdits((e) => ({ ...e, [key]: { ...e[key], ...p } }));

  /** "tomorrow" and "Mon 28.12" read better than a bare date. */
  const near = (d: string) => { const n = Math.round((+new Date(`${d}T12:00:00`) - +new Date(new Date().setHours(12, 0, 0, 0))) / 864e5); return n === 0 ? t("brief.today") : n === 1 ? t("brief.tomorrow") : day(d); };
  const hours = (x: { start: string; end: string }) => `\u2066${x.start}${x.end !== x.start ? `\u2060–\u2060${x.end}` : ""}\u2069`;
  const what = (c: Candidate) => {
    const s = c.slots?.[0], kind = s && t(`suggest.had.${s.kind}`);
    if (c.intent === "cancel") return s ? t("suggest.do.cancelClass", { kind, when: `${near(c.date)} ${hours(s)}` }) : t("suggest.do.cancelNote", { date: near(c.date) });
    if (c.intent === "update" && s) return t("suggest.do.updateClass", { kind, when: near(c.date), what: [t(`cal.change.${c.change!.what}`), c.change!.location, c.change!.what === "time" && `\u2066${c.start}\u2069`].filter(Boolean).join(" · ") });
    if (!c.date) return t("suggest.pickDate");
    if (c.was) { const same = c.was.slice(0, 10) === c.date, at = (d: string, h: string) => (same ? h : `${day(d)}${h !== c.start ? ` ${h}` : ""}`); return t("suggest.do.deadline", { name: c.title, from: at(c.was.slice(0, 10), c.was.slice(11)), to: same ? c.start : `${day(c.date)}${c.was.slice(11) !== c.start ? ` ${c.start}` : ""}` }); }
    return t(`suggest.do.${c.intent === "update" ? "new" : c.intent ?? "new"}`, { date: day(c.date) });
  };

  async function approve(raw: Candidate) {
    const c = raw.intent === "cancel" && !raw.slots ? { ...raw, title: t("suggest.cancelTitle", { title: raw.title }) } : raw;
    const done = await applyEvent(c, `${t("suggest.from")}: ${c.source.subject}\n${c.source.snippet}`), first = list.find((x) => x.key === c.key);
    setAiItems((x) => x.filter((y) => y.key !== c.key));
    const say = (x: Candidate) => `${x.intent ?? "new"} ${x.kind} ${x.date} ${x.allDay ? "" : x.start}`.trim();
    if (first) { void learn({ task: "date", text: c.source.snippet, said: say(first), want: say(c) }); if (c.intent !== "new") await dismiss([c.key]); }
    const said = c.intent === "cancel" ? (done.missing ? "cancelNone" : "cancelled") : c.intent === "update" && !done.missing ? "updated" : c.intent === "move" ? (done.missing ? "added" : "moved") : (c.intent === "extend" || c.target) && !done.missing ? "extended" : "added";
    toast(t(`suggest.${said}`), 6000, { label: t("dnd.undo"), run: () => { void done.undo(); if (c.intent !== "new") void restore(c.key); } });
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

  return (
    <section className="space-y-3 card rounded-2xl bg-white p-4 shadow-sm" aria-label={t("suggest.title")}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-lg font-semibold"><AppIcon n="download" /> {t("suggest.title")}</h2>
        <Button variant="subtle" onClick={() => void scanAi()} disabled={ai === "busy" || !msgs.length}>{ai === "busy" ? t("common.loading") : <><AppIcon n="sparkles" /> {t("suggest.ai")}</>}</Button>
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
      </div>
      <p className="text-xs text-slate-500">{t("suggest.hint")}</p>
      {!rows.length ? <p className="py-6 text-center text-sm text-slate-500"><AppIcon n="leaf" /> {t("suggest.none")}</p> : (
        <ul className="space-y-2">
          {rows.map((c) => (
            <li key={c.key} data-intent={c.intent ?? "new"} className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              {c.intent && c.intent !== "new" && <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.intent === "cancel" ? "pill-urgent" : c.intent === "move" || c.intent === "update" ? "pill-warn" : "pill-ok"}`}>{t(`suggest.is.${c.intent}`)}</span>
                {c.oldDate && <span className="text-slate-500 line-through">{day(c.oldDate)}</span>}
                {c.was && <span className="text-slate-500 line-through">{day(c.was.slice(0, 10))} <bdi>{c.was.slice(11)}</bdi></span>}
                {c.date ? <span>{day(c.date)}{c.target && <> <bdi>{c.start}</bdi></>}{c.slots && <> · {t(`suggest.kind.${c.slots[0].kind}`)} {hours(c.slots[0])}</>}</span> : <span>{t(c.shift === 7 ? "suggest.nextWeek" : "suggest.putOff")}</span>}
              </p>}
              {!c.slots && <><div className="flex flex-wrap items-center gap-2">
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
                <span className="text-xs text-brand-700">{names.get(c.courseId) ?? ""}</span>
              </div></>}
              {c.slots && <p className="text-sm font-medium text-slate-900">{names.get(c.courseId) ?? ""}</p>}
              {c.alt && <p className="text-xs text-slate-600" data-alt><AppIcon n="info" /> {t("suggest.alt")}{c.alt.time ? <> <bdi dir="ltr">{hours(c.alt.time)}</bdi></> : <>: <span dir="auto">{c.alt.quote}</span></>}</p>}
              <blockquote className="border-s-2 border-slate-100 ps-2 text-xs text-slate-600" dir="auto">
                <a href={c.source.id.startsWith("mail:") ? `#/mail?m=${encodeURIComponent(c.source.id.slice(5))}` : `#/course/${encodeURIComponent(c.courseId)}?tab=forums&d=${encodeURIComponent(c.source.id)}`} className="font-medium text-slate-700 hover:underline">{c.source.subject}</a>
                {c.source.snippet && <>: “{c.source.snippet}”</>}
              </blockquote>
              <div className="flex flex-wrap gap-2">
                <Button className="!py-1 text-start" disabled={!c.date} onClick={() => void approve(c)}><AppIcon n="check" /> {what(c)}</Button>
                <Button variant="ghost" className="!py-1" onClick={() => { if (c.intent) void learn({ task: "date", text: c.source.snippet, said: `${c.intent} ${c.kind} ${c.date}`, want: "" }); void dismiss([c.key]); setAiItems((x) => x.filter((y) => y.key !== c.key)); }}>{t("suggest.dismiss")}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 1 && <button type="button" onClick={() => { void dismiss(rows.map((r) => r.key)); setAiItems([]); }} className="text-xs text-slate-500 hover:text-slate-800">{t("suggest.dismissAll")}</button>}
      <p className="text-[11px] text-slate-400"><AppIcon n="lock" /> {t("suggest.privacy")}</p>
    </section>
  );
}
