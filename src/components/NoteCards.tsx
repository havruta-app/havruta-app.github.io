/** Flashcards from one note or several: cards written in the note (no AI), or cards the AI writes from it. Preview, then add. */
import { useFocusTrap } from "./useFocusTrap";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { localCards } from "../notes/concepts";
import { newCard, parseJsonArray, validCards, type ImportedCard } from "../study/srs";
import { isDemo } from "../demo/mode";
import { Markdown } from "./Markdown";
import { Alert, Button } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export interface NoteText { /** Cards made from it keep a link back. */ id?: string; title: string; body: string }
export function NoteCards({ courseId, notes, onAdded, onClose }: { courseId: string; notes: NoteText[]; onAdded?: (ids: string[]) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  // Offered only to someone who has an AI key; the cards in the note itself need none.
  const [canAi, setCanAi] = useState(isDemo());
  useEffect(() => { void (async () => {
    const [{ getLlmSettings, keyName }, { vault }] = await Promise.all([import("../llm/client"), import("../crypto/vault")]);
    if (vault.isUnlocked() && await vault.get(keyName((await getLlmSettings()).provider))) setCanAi(true);
  })().catch(() => {}); }, []);
  const title = notes.map((n) => n.title).join(", ").slice(0, 200), body = notes.length === 1 ? notes[0].body : notes.map((n) => `## ${n.title}\n${n.body}`).join("\n\n");
  const { t, i18n } = useTranslation();
  const local = useMemo(() => notes.flatMap((n) => localCards(n.body, n.title).map((c) => ({ ...c, noteId: n.id }))), [notes]);
  const [shown, setShown] = useState(40);
  const [ai, setAi] = useState<(ImportedCard & { noteId?: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const all = [...local, ...ai];

  async function withAi() {
    setBusy(true); setErr("");
    try {
      let out = "";
      if (isDemo()) out = JSON.stringify([{ front: t("noteCards.demoFront"), back: t("noteCards.demoBack") }]);
      else {
        const [{ streamChat }, { studyPrompts }] = await Promise.all([import("../llm/client"), import("../study")]);
        const system = studyPrompts.cards(i18n.language, 10).replace(/ Take sourceRef[^.]*\./, "");
        await streamChat({ system, context: `# ${title}\n\n${body.slice(0, 40000)}`, turns: [{ role: "user", text: "Go." }], onText: (d) => { out += d; } });
      }
      const v = validCards(parseJsonArray(out)).map((c) => ({ front: c.front, back: c.back, source: title, noteId: notes.length === 1 ? notes[0].id : undefined }));
      if (!v.length) setErr(t("study.badJson")); else { setAi(v); setShown((x) => Math.max(x, local.length + v.length)); }
    } catch (e) {
      setErr((e as { code?: string }).code === "NO_KEY" ? t("noteCards.noKey") : t("noteCards.aiFail"));
    } finally { setBusy(false); }
  }

  async function add() {
    const pick = all.filter((_, i) => !skip.has(i));
    const made = pick.map((c) => newCard({ courseId, front: c.front, back: c.back, source: c.source, sourceNoteId: c.noteId }));
    await db.flashcards.bulkPut(made);
    onAdded?.(made.map((c) => c.id));
    toast(t("noteCards.added", { count: pick.length }));
    onClose();
  }

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={t("noteCards.title")} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[85dvh] w-full max-w-xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold"><AppIcon n="layers" /> {t("noteCards.title")}</h2>
        <p className="text-sm text-slate-600">{t("noteCards.hint")}</p>
        <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs text-slate-600" dir="auto">{t("noteCards.syntax")}</pre>
        {!all.length && <p className="text-sm text-slate-500">{t("noteCards.none")}</p>}
        {!!all.length && (
          <ul className="space-y-2">
            {all.slice(0, shown).map((c, i) => (
              <li key={i} className="flex items-start gap-2 rounded-xl p-2 ring-1 ring-slate-200">
                <input type="checkbox" checked={!skip.has(i)} aria-label={c.front} onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} className="mt-1" />
                <div className="min-w-0 flex-1 text-sm"><div className="font-medium"><Markdown text={c.front} /></div><div className="max-h-40 overflow-y-auto text-slate-600"><Markdown text={c.back} className="text-xs" /></div></div>
                {i >= local.length && <span className="ms-auto shrink-0 text-xs text-brand-700"><AppIcon n="sparkles" /> AI</span>}
              </li>
            ))}
          </ul>
        )}
        {all.length > shown && <button type="button" onClick={() => setShown(shown + 100)} className="act">{t("noteCards.more", { count: all.length - shown })}</button>}
        {err && <Alert tone="error">{err}</Alert>}
        {canAi && <button type="button" onClick={() => void withAi()} disabled={busy || !body.trim()} className="act disabled:opacity-50"><AppIcon n="sparkles" /> {busy ? t("study.making") : t("noteCards.ai")}</button>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void add()} disabled={!all.length || all.length === skip.size}><AppIcon n="plus" /> {t("noteCards.add", { count: all.length - skip.size })}</Button>
                    <Button variant="subtle" className="ms-auto" onClick={onClose}>{t("common.close")}</Button>
        </div>
      </div>
    </div>
  );
}
