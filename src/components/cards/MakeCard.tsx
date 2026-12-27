/** New flashcard from selected text: as the answer, as the question, or as a sentence with a hidden part. From a note, the card remembers it. */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { hideWords } from "../../study/hideWords";
import { hasCloze, newCard, toCards } from "../../study/srs";
import { GENERAL } from "../../notes/tree";
import { splitTerm } from "../../study/deck";
import { Markdown } from "../Markdown";
import { Modal } from "../Modal";
import { toast } from "../fx";
import { Button, Select, Textarea } from "../ui";
import { AppIcon } from "../ui/AppIcons";

type As = "back" | "front" | "cloze";
export function MakeCard({ courseId, text, img, source, sourceNoteId, tags, onClose }: { courseId: string; text: string; /** A picture cut from a file: one side of the card. */ img?: string; source: string; sourceNoteId?: string; tags?: string[]; onClose: () => void }) {
  const { t } = useTranslation(), prefs = useCoursePrefs();
  const [as, setAs] = useState<As>("back"), [imgOn, setImgOn] = useState<"front" | "back">("front");
  // "Heap: a tree where…" is already a question and its answer.
  const [term] = useState(() => (sourceNoteId ? splitTerm(text) : null));
  const [front, setFront] = useState(term?.front ?? "");
  const [back, setBack] = useState((term?.back ?? text).slice(0, 4000));
  const [to, setTo] = useState(courseId === GENERAL ? "" : courseId);
  const courses = useLiveQuery(async () => (courseId === GENERAL ? (await db.courses.toArray()).filter((c) => !isHidden(c.id, prefs)) : []), [courseId, prefs]) ?? [];
  const ta = useRef<HTMLTextAreaElement>(null), busy = useRef(false);
  const turn = (v: As) => { setAs(v); setFront(v === "back" ? term?.front ?? "" : text.slice(0, 2000)); setBack(v === "back" ? (term?.back ?? text).slice(0, 4000) : ""); };
  // With a picture, its side may have no words.
  const filled = (s: string, side: "front" | "back") => s.trim() || (img && imgOn === side ? t(side === "front" ? "studio.pictureQ" : "studio.pictureA") : "");
  const hide = () => { const el = ta.current; if (!el || el.selectionStart === el.selectionEnd) { toast(t("studio.pickWord")); return; } hideWords(el); };
  const made = as === "cloze" ? (hasCloze(front) ? toCards([{ front: front.trim(), back: back.trim() }]) : []) : filled(front, "front") && filled(back, "back") ? (img ? [{ front: filled(front, "front"), back: filled(back, "back") }] : toCards([{ front: front.trim(), back: back.trim() }])) : [];
  async function save() {
    if (!made.length || !to || busy.current) return;
    busy.current = true;
    try { await db.flashcards.bulkPut(made.map((c) => newCard({ courseId: to, front: c.front, back: c.back, source: source.slice(0, 120), sourceNoteId, tags, ...(img ? { img, imgOn } : {}) }))); } catch { busy.current = false; toast(t("cardAdd.failed"), 6000); return; }
    toast(t("studio.cardSaved", { count: made.length })); onClose();
  }
  return (
    <Modal title={<><AppIcon n="layers" /> {t("studio.toCard")}</>} onClose={onClose}>
      <form data-make-card className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.requestSubmit(); } }}>
        {img ? <>
          <div className="rounded-xl bg-white p-2 ring-1 ring-slate-200"><img src={img} alt={t("studio.pictureAlt")} className="mx-auto max-h-48 w-auto max-w-full object-contain" /></div>
          <div role="radiogroup" aria-label={t("studio.pictureOn")} className="flex flex-wrap gap-1 text-xs">{(["front", "back"] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={imgOn === v} onClick={() => setImgOn(v)} className={`min-h-9 rounded-lg px-3 font-medium ${imgOn === v ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700"}`}>{t(v === "front" ? "studio.pictureFront" : "studio.pictureBack")}</button>)}</div>
        </> : <div role="radiogroup" aria-label={t("studio.useAs")} className="flex flex-wrap gap-1 text-xs">
          {(["back", "front", "cloze"] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={as === v} onClick={() => turn(v)} className={`min-h-9 rounded-lg px-3 font-medium ${as === v ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700"}`}>{t(`studio.as.${v}`)}</button>)}
        </div>}
        {courseId === GENERAL && <Select value={to} onChange={(e) => setTo(e.target.value)} aria-label={t("notes.moveCourse")}><option value="" disabled>{t("notes.pickCourse")}</option>{courses.map((c) => <option key={c.id} value={c.id}>{courseName(c, prefs)}</option>)}</Select>}
        <label className="block text-xs font-medium text-slate-600">{t(as === "cloze" ? "studio.sentence" : "studio.front")}<Textarea ref={ta} autoFocus={as === "back"} rows={as === "back" ? 2 : 4} dir="auto" value={front} onChange={(e) => setFront(e.target.value)} /></label>
        {as === "cloze" && <Button type="button" variant="subtle" onMouseDown={(e: React.MouseEvent) => e.preventDefault()} onClick={hide}><AppIcon n="eyeOff" /> {t("studio.hide")}</Button>}
        <label className="block text-xs font-medium text-slate-600">{t(as === "cloze" ? "studio.extra" : "studio.back")}<Textarea rows={as === "back" ? 4 : 2} dir="auto" value={back} onChange={(e) => setBack(e.target.value)} /></label>
        {made[0] && /[$`*]|\[…\]/.test(made[0].front + made[0].back) && <div aria-label={t("notes.mode.preview")} role="group" className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200"><Markdown text={made[0].front} /><Markdown text={made[0].back} className="text-slate-600" /></div>}
        <p className="break-words text-xs text-slate-500"><AppIcon n={sourceNoteId ? "notebook" : "tag"} /> <bdi>{source}</bdi></p>
        <Button type="submit" disabled={!made.length || !to}>{t("studio.saveCard")}</Button>
      </form>
    </Modal>
  );
}
