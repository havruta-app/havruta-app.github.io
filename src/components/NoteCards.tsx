/** Flashcards from one note: cards written in the note (no AI), or cards the AI writes from it. Preview, then add. */
import { useFocusTrap } from "./useFocusTrap";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { localCards } from "../notes/concepts";
import { newCard, parseJsonArray, validCards, type ImportedCard } from "../study/srs";
import { isDemo } from "../demo/mode";
import { Alert, Button } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export function NoteCards({ courseId, title, body, onClose }: { courseId: string; title: string; body: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const { t, i18n } = useTranslation();
  const local = useMemo(() => localCards(body, title), [body, title]);
  const [ai, setAi] = useState<ImportedCard[]>([]);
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
      const v = validCards(parseJsonArray(out)).map((c) => ({ front: c.front, back: c.back, source: title }));
      if (!v.length) setErr(t("study.badJson")); else setAi(v);
    } catch (e) {
      setErr((e as { code?: string }).code === "NO_KEY" ? t("noteCards.noKey") : t("noteCards.aiFail"));
    } finally { setBusy(false); }
  }

  async function add() {
    const pick = all.filter((_, i) => !skip.has(i));
    await db.flashcards.bulkPut(pick.map((c) => newCard({ courseId, front: c.front, back: c.back, source: c.source })));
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
            {all.map((c, i) => (
              <li key={i} className="flex items-start gap-2 rounded-xl p-2 ring-1 ring-slate-200">
                <input type="checkbox" checked={!skip.has(i)} aria-label={c.front} onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} className="mt-1" />
                <div className="min-w-0 text-sm" dir="auto"><div className="font-medium">{c.front}</div><div className="text-slate-600">{c.back}</div></div>
                {i >= local.length && <span className="ms-auto shrink-0 text-xs text-brand-700"><AppIcon n="sparkles" /> AI</span>}
              </li>
            ))}
          </ul>
        )}
        {err && <Alert tone="error">{err}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void add()} disabled={!all.length || all.length === skip.size}><AppIcon n="plus" /> {t("noteCards.add", { count: all.length - skip.size })}</Button>
          <Button variant="subtle" onClick={() => void withAi()} disabled={busy || !body.trim()}>{busy ? "…" : <><AppIcon n="sparkles" /> {t("noteCards.ai")}</>}</Button>
          <Button variant="subtle" className="ms-auto" onClick={onClose}>{t("common.close")}</Button>
        </div>
      </div>
    </div>
  );
}
