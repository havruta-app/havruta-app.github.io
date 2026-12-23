/** One recording: open it, mark it as watched or in progress, and keep timestamped chapters under it. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { EMPTY_REC, editRec, formatTime, jumpUrl, MAX_MARKS, parseTime, sortMarks, type RecState, type Watch } from "../study/chapters";
import { safeHref } from "../lib/safe";
import { isDemo } from "../demo/mode";
import { toast } from "./fx";
import { Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const NEXT: Record<Watch, Watch> = { new: "mid", mid: "done", done: "new" };
const ICON: Record<Watch, string> = { new: "circle", mid: "half", done: "check" };
const TONE: Record<Watch, string> = { new: "bg-white text-slate-600 ring-1 ring-slate-300", mid: "bg-amber-100 text-amber-900", done: "bg-emerald-100 text-emerald-900" };

export function RecordingRow({ courseId, id, href, name, sub, host, st = EMPTY_REC }: { courseId: string; id: string; href: string; name: string; sub?: string; host?: string; st?: RecState }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState("");
  const [title, setTitle] = useState("");
  const [bad, setBad] = useState(false);
  const safe = safeHref(href, { allowHttp: true });
  if (!safe) return null;
  const video = st.url ?? safe;
  const edit = (fn: (r: RecState) => RecState) => void editRec(courseId, id, fn);
  const resume = st.s === "mid" && st.at ? st.at : 0;

  async function jump(sec: number) {
    if (isDemo()) { toast(t("rec.demo"), 4000); return; }
    const url = jumpUrl(video, sec);
    if (url) { window.open(url, "_blank", "noopener"); return; }
    // This player can't be opened at a time from a link: copy the time and open the recording.
    try { await navigator.clipboard.writeText(formatTime(sec)); toast(t("rec.copiedTime", { time: formatTime(sec) }), 4000); } catch { toast(t("rec.goTo", { time: formatTime(sec) }), 4000); }
    window.open(video, "_blank", "noopener");
  }
  function add() {
    const at = parseTime(time);
    if (at === null || !title.trim()) { setBad(true); return; }
    if (st.marks.length >= MAX_MARKS) { toast(t("rec.full", { max: MAX_MARKS })); return; }
    edit((r) => ({ ...r, marks: sortMarks([...r.marks, { id: crypto.randomUUID(), t: at, title: title.trim().slice(0, 120) }]) }));
    setTime(""); setTitle(""); setBad(false);
  }

  return (
    <li>
      <div className="flex min-h-11 items-center gap-1 rounded-xl hover:bg-white">
        <a href={(resume && jumpUrl(video, resume)) || safe} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm"
          onClick={(e) => { if (isDemo()) { e.preventDefault(); toast(t("rec.demo"), 4000); } if (st.s === "new") edit((r) => ({ ...r, s: "mid" })); }}>
          <span aria-hidden><AppIcon n="play" /></span>
          <span className="min-w-0 flex-1"><span className="break-words font-medium text-slate-800">{name}</span>
            {host && <span className="ms-2 rounded-full bg-violet-100 px-1.5 py-0.5 text-[11px] text-violet-800">{host === "video" ? t("rec.videoFile") : host}</span>}
            {(sub || resume > 0) && <span className="block text-xs text-slate-500">{sub}{resume > 0 && <> · {t("rec.resume")} <bdi>{formatTime(resume)}</bdi></>}</span>}
          </span>
        </a>
        <button type="button" onClick={() => edit((r) => ({ ...r, s: NEXT[r.s] }))} title={t(`rec.watch.${st.s}`)} aria-label={`${t("rec.watchLabel", { name })}: ${t(`rec.watch.${st.s}`)}`}
          className={`min-h-8 min-w-8 shrink-0 rounded-full px-2 text-xs font-medium ${TONE[st.s]}`}><span aria-hidden><AppIcon n={ICON[st.s]} /></span><span className="hidden sm:inline"> {t(`rec.watch.${st.s}`)}</span></button>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t("rec.chaptersOf", { name })} title={t("rec.chapters")}
          className="min-h-8 min-w-8 shrink-0 rounded-lg px-1.5 text-xs text-slate-600 hover:bg-slate-100"><AppIcon n="bookmark" />{st.marks.length > 0 && <span className="ms-0.5 tabular-nums">{st.marks.length}</span>}</button>
      </div>
      {open && (
        <div className="mb-2 ms-3 space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
          {st.s === "mid" && (
            <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">{t("rec.stoppedAt")}
              <Input key={st.at ?? "none"} dir="ltr" defaultValue={st.at ? formatTime(st.at) : ""} placeholder="24:15" className="!w-24 !py-1 text-center"
                onBlur={(e) => { const v = e.target.value.trim() ? parseTime(e.target.value) : undefined; if (v === null) toast(t("rec.badTime")); else if (v !== st.at) edit((r) => ({ ...r, at: v })); }} />
            </label>
          )}
          {st.marks.length > 0 && (
            <ul className="space-y-1">
              {st.marks.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-x-2">
                  <button type="button" onClick={() => void jump(m.t)} className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-start text-slate-800 hover:text-brand-700">
                    <bdi dir="ltr" className="shrink-0 rounded bg-slate-100 px-1.5 text-xs tabular-nums">{formatTime(m.t)}</bdi><span className="min-w-0 break-words" dir="auto">{m.title}</span></button>
                  <button type="button" aria-label={`${t("rec.removeMark")}: ${m.title}`} className="min-h-8 min-w-8 rounded-lg text-slate-400 hover:bg-slate-100" onClick={() => edit((r) => ({ ...r, marks: r.marks.filter((x) => x.id !== m.id) }))}><AppIcon n="x" /></button>
                  <input key={m.note ?? ""} defaultValue={m.note ?? ""} maxLength={500} dir="auto" placeholder={t("rec.notePh")} aria-label={`${t("rec.notePh")}: ${m.title}`} className="w-full bg-transparent px-1 text-xs text-slate-600 outline-none focus:ring-2 focus:ring-brand-300"
                    onBlur={(e) => { const v = e.target.value.trim() || undefined; if (v !== m.note) edit((r) => ({ ...r, marks: r.marks.map((x) => (x.id === m.id ? { ...x, note: v } : x)) })); }} />
                </li>
              ))}
            </ul>
          )}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <Input dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} placeholder="24:15" aria-label={t("rec.time")} className="!w-24 !py-1 text-center" />
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t("rec.markPh")} aria-label={t("rec.markTitle")} dir="auto" className="!w-auto min-w-40 flex-1 !py-1" />
            <Button type="submit" variant="subtle" className="!py-1"><AppIcon n="plus" /> {t("rec.addMark")}</Button>
          </form>
          {bad && <p role="alert" className="text-xs text-red-700">{t("rec.badMark")}</p>}
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer">{t("rec.direct")}</summary>
            <p className="my-1">{t("rec.directHint")}</p>
            <Input key={st.url ?? ""} dir="ltr" defaultValue={st.url ?? ""} placeholder="https://" aria-label={t("rec.direct")} className="!py-1"
              onBlur={(e) => { const raw = e.target.value.trim(), url = raw ? safeHref(raw, { allowHttp: true }) : undefined; if (raw && !url) toast(t("rec.badUrl")); else if (url !== st.url) edit((r) => ({ ...r, url })); }} />
          </details>
        </div>
      )}
    </li>
  );
}
