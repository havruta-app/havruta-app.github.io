/** Pieces of the assistant's screen: what it reads, earlier conversations, the no-key card, and the cards / quiz it makes. */
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FileSource } from "../components/AiChat";
import { Modal } from "../components/Modal";
import { Markdown } from "../components/Markdown";
import { Alert, Button, Input } from "../components/ui";
import { toast } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import type { IconName } from "../components/ui/AppIcons";
import { llmErrorText } from "../llm/errorText";
import type { ImportedCard, QuizQ } from "../study/srs";
import { make, saveCards, type Make } from "./actions";
import type { Conversation } from "./history";
import type { Source, SourceKind } from "./sources";

const QuizGuest = lazy(() => import("../share/GuestView").then((m) => ({ default: m.QuizGuest })));
const ShareButton = lazy(() => import("../share/ShareButton").then((m) => ({ default: m.ShareButton })));

export const KIND_ICONS: Record<SourceKind, IconName> = { outline: "folderOpen", deadlines: "alarm", grading: "target", grades: "chart", file: "file", note: "notebook", message: "megaphone", recording: "video", help: "help", extra: "book" };

/** "Answers from: …" One line; opens into a list where every source can be switched on or off. */
export function SourceBar({ sources, onToggle, onAll, unread, onRead, hint }: { sources: Source[]; onToggle: (id: string) => void; onAll: (on: boolean) => void; unread: FileSource[]; onRead?: (f: FileSource) => Promise<void>; hint: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState("");
  const on = sources.filter((s) => !s.off);
  return (
    <div className="text-xs" data-sources>
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="flex min-h-9 w-full items-center gap-1.5 rounded-lg px-1 text-start text-slate-600 hover:text-slate-900">
        <AppIcon n="layers" />
        <span className="min-w-0 flex-1 truncate">{on.length ? <>{t("chat.readsFrom")} <span className="font-medium text-slate-800">{on.slice(0, 3).map((s) => s.label).join(" · ")}{on.length > 3 ? ` +${on.length - 3}` : ""}</span></> : t("chat.readsNothing")}</span>
        <span className={`transition ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
      </button>
      {open && (
        <div className="mb-1.5 max-h-[38dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5">
          <div className="flex items-center gap-1 px-1.5 pb-1">
            <p className="min-w-0 flex-1 text-[11px] leading-snug text-slate-500">{hint}</p>
            {sources.length > 1 && <button type="button" onClick={() => onAll(!on.length)} className="min-h-8 shrink-0 rounded-lg px-2 font-medium text-brand-700 hover:bg-brand-50">{t(on.length ? "chat.noneSrc" : "chat.allSrc")}</button>}
          </div>
          {sources.map((s) => (
            <label key={s.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-1.5 hover:bg-slate-50">
              <input type="checkbox" checked={!s.off} onChange={() => onToggle(s.id)} className="h-4 w-4 shrink-0 accent-brand-700" />
              <AppIcon n={KIND_ICONS[s.kind]} /><bdi className="min-w-0 flex-1 truncate text-slate-700">{s.label}</bdi>
              {s.personal && <span className="shrink-0 rounded-full bg-amber-50 px-1.5 text-[11px] font-medium text-amber-800">{t("chat.personal")}</span>}
            </label>
          ))}
          {onRead && unread.length > 0 && <>
            <p className="border-t border-slate-100 px-1.5 pb-0.5 pt-2 text-[11px] font-semibold text-slate-500">{t("chat.unread")}</p>
            {unread.slice(0, 80).map((f) => (
              <button key={f.name} type="button" disabled={!!reading} onClick={async () => { setReading(f.name); try { await onRead(f); } finally { setReading(""); } }}
                className="flex min-h-10 w-full items-center gap-2 rounded-lg px-1.5 text-start text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                <AppIcon n={reading === f.name ? "hourglass" : "plus"} /><bdi className="min-w-0 flex-1 truncate">{f.name}</bdi>
              </button>
            ))}
          </>}
        </div>
      )}
    </div>
  );
}

export function HistoryList({ list, current, onOpen, onRename, onDelete, onClear }: { list: Conversation[]; current: string; onOpen: (c: Conversation) => void; onRename: (id: string, title: string) => void; onDelete: (c: Conversation) => void; onClear: () => void }) {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ id: string; title: string } | null>(null);
  const nq = q.trim().toLowerCase();
  const shown = list.filter((c) => !nq || c.title.toLowerCase().includes(nq) || c.turns.some((x) => x.text.toLowerCase().includes(nq)));
  if (!list.length) return <p className="p-6 text-center text-sm text-slate-500">{t("chat.noHistory")}</p>;
  return (
    <div className="space-y-2 p-3">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("chat.searchHistory")} aria-label={t("chat.searchHistory")} dir="auto" />
      <ul className="space-y-1">
        {shown.map((c) => (
          <li key={c.id} className={`flex items-center gap-1 rounded-xl bg-white pe-1 ring-1 ${c.id === current ? "ring-brand-300" : "ring-slate-200"}`}>
            {edit?.id === c.id ? (
              <form data-own-esc className="flex min-w-0 flex-1 gap-1 p-1" onSubmit={(e) => { e.preventDefault(); onRename(c.id, edit.title); setEdit(null); }}>
                <Input autoFocus value={edit.title} maxLength={80} dir="auto" aria-label={t("chat.rename")} onChange={(e) => setEdit({ ...edit, title: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEdit(null); } }} />
                <Button type="submit" className="shrink-0">{t("common.save")}</Button>
              </form>
            ) : <>
              <button type="button" onClick={() => onOpen(c)} className="min-h-12 min-w-0 flex-1 px-3 py-1.5 text-start">
                <span className="block truncate text-sm font-medium text-slate-800" dir="auto">{c.title || t("chat.new")}</span>
                <span className="block text-[11px] tabular-nums text-slate-500">{new Date(c.at).toLocaleDateString(i18n.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              </button>
              <button type="button" onClick={() => setEdit({ id: c.id, title: c.title })} aria-label={`${t("chat.rename")}: ${c.title}`} className="min-h-10 min-w-10 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="pencil" /></button>
              <button type="button" onClick={() => onDelete(c)} aria-label={`${t("common.delete")}: ${c.title}`} className="min-h-10 min-w-10 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"><AppIcon n="trash" /></button>
            </>}
          </li>
        ))}
      </ul>
      {!shown.length && <p className="py-3 text-center text-sm text-slate-500">{t("chat.noMatch")}</p>}
      <button type="button" onClick={() => { if (confirm(t("chat.clearConfirm"))) onClear(); }} className="min-h-10 rounded-lg px-2 text-xs font-medium text-red-700 hover:bg-red-50">{t("chat.clearAll")}</button>
    </div>
  );
}

/** No key yet: what it is, why it is private, and what still works. */
export function SetupCard({ onLeave }: { onLeave?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4" data-ai-setup>
      <p className="font-semibold text-slate-900"><AppIcon n="key" /> {t("chat.setupTitle")}</p>
      <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
        {(["setup1", "setup2", "setup3"] as const).map((k) => <li key={k} className="flex gap-2"><span className="mt-0.5 text-emerald-700"><AppIcon n="check" /></span><span>{t(`chat.${k}`)}</span></li>)}
      </ul>
      <a href="#/settings" onClick={() => { onLeave?.(); sessionStorage.setItem("havruta.scrollTo", "set-ai"); setTimeout(() => dispatchEvent(new Event("havruta:settings-jump")), 50); }}
        className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">{t("chat.addKey")}</a>
    </div>
  );
}

/** Cards or a quiz made from one answer: look them over, drop what is not needed, then keep them. */
export function MakeDialog({ kind, text, courseId, title, onClose }: { kind: Make; text: string; courseId?: string; title: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [cards, setCards] = useState<ImportedCard[] | null>(null);
  const [quiz, setQuiz] = useState<QuizQ[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const [round, setRound] = useState(0);
  const lang = useRef(i18n.language);
  useEffect(() => {
    const ac = new AbortController();
    setErr("");
    void (async () => {
      try {
        if (kind === "cards") { const c = await make("cards", text, lang.current, ac.signal); if (ac.signal.aborted) return; if (c.length) setCards(c); else setErr(t("study.badJson")); }
        else { const q = await make("quiz", text, lang.current, ac.signal); if (ac.signal.aborted) return; if (q.length) setQuiz(q); else setErr(t("study.badJson")); }
      } catch (e) { if (!ac.signal.aborted) setErr(llmErrorText(e, t)); }
    })();
    return () => ac.abort();
  }, [kind, text, round, t]);
  const ready = cards || quiz;
  return (
    <Modal wide onClose={onClose} title={<><AppIcon n={kind === "cards" ? "layers" : "target"} /> {t(kind === "cards" ? "chat.cardsTitle" : "chat.quizTitle")}</>}>
      {err ? <><Alert tone="error">{err}</Alert><Button variant="subtle" onClick={() => setRound((n) => n + 1)}><AppIcon n="refresh" /> {t("chat.retry")}</Button></>
        : !ready && <p role="status" className="flex items-center gap-2 py-6 text-sm text-slate-600"><span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-brand-100 border-t-brand-600" /> {t("study.making")}</p>}
      {cards && <>
        <ul className="space-y-2">
          {cards.map((c, i) => (
            <li key={i} className="flex items-start gap-2 rounded-xl border border-slate-200 p-3">
              <div className="min-w-0 flex-1 space-y-1"><Markdown text={c.front} className="text-sm font-medium" /><Markdown text={c.back} className="text-sm text-slate-600" /></div>
              <button type="button" onClick={() => setCards(cards.filter((_, k) => k !== i))} aria-label={t("chat.dropCard", { n: i + 1 })} className="min-h-9 min-w-9 shrink-0 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
            </li>
          ))}
        </ul>
        {courseId && <Button disabled={!cards.length} onClick={async () => { await saveCards(courseId, cards, title); toast(t("study.cards.added", { count: cards.length })); onClose(); }}>{t("chat.keepCards", { count: cards.length })}</Button>}
      </>}
      {quiz && <>
        <Suspense fallback={null}><QuizGuest item={{ v: 1, t: "quiz", title, qs: quiz }} link="" /></Suspense>
        <div className="flex flex-wrap gap-2">
          {courseId && <Button variant="subtle" disabled={saved} onClick={async () => { const { saveQuiz } = await import("../study/quizzes"); await saveQuiz(courseId, { title, qs: quiz }); setSaved(true); toast(t("common.saved")); }}><AppIcon n={saved ? "check" : "clipboard"} /> {t(saved ? "common.saved" : "chat.keepQuiz")}</Button>}
          <Suspense fallback={null}><ShareButton variant="ghost" build={() => ({ v: 1, t: "quiz", title, qs: quiz })} /></Suspense>
        </div>
      </>}
    </Modal>
  );
}
