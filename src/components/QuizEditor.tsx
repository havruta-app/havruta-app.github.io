import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { QuizQ } from "../study/srs";
import { quizProblems } from "../study/quizzes";
import { Alert, Button, Card, Input, Textarea } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const blank = (): QuizQ => ({ q: "", options: ["", "", "", ""], answer: 0, explain: "" });

/** Write or edit a short quiz by hand: multiple choice (2–6 options) or open questions, with explanations. */
export function QuizEditor({ title: t0 = "", qs: q0, onSave, onCancel }: { title?: string; qs?: QuizQ[]; onSave: (title: string, qs: QuizQ[]) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(t0);
  const [qs, setQs] = useState<QuizQ[]>(q0?.length ? q0 : [blank()]);
  const [bad, setBad] = useState<number[]>([]);
  const set = (i: number, patch: Partial<QuizQ>) => setQs((l) => l.map((q, k) => (k === i ? { ...q, ...patch } : q)));

  function save() {
    // Drop empty trailing options, then check.
    const clean = qs.map((q) => {
      if (!q.options) return { ...q, q: q.q.trim(), answer: String(q.answer).trim(), explain: q.explain.trim() };
      const keep = q.options.map((o, k) => ({ o: o.trim(), k })).filter((x) => x.o);
      const answer = keep.findIndex((x) => x.k === q.answer);
      return { ...q, q: q.q.trim(), options: keep.map((x) => x.o), answer, explain: q.explain.trim() };
    });
    const problems = quizProblems(clean);
    setBad(problems);
    if (!problems.length && title.trim()) onSave(title.trim(), clean);
  }

  return (
    <Card className="space-y-3">
      <h3 className="font-semibold"><AppIcon n="write" /> {t("quizEdit.title")}</h3>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("quizEdit.name")} aria-label={t("quizEdit.name")} dir="auto" />
      {qs.map((q, i) => (
        <fieldset key={i} className={`space-y-2 rounded-xl border p-3 ${bad.includes(i) ? "border-red-300 bg-red-50/50" : "border-slate-200"}`}>
          <legend className="px-1 text-xs text-slate-500">{t("study.quiz.q", { n: i + 1 })}</legend>
          <Textarea rows={2} dir="auto" value={q.q} onChange={(e) => set(i, { q: e.target.value })} placeholder={t("quizEdit.question")} aria-label={t("quizEdit.question")} />
          <div className="flex gap-2 text-xs">
            <label className="flex items-center gap-1"><input type="radio" checked={!!q.options} onChange={() => set(i, { options: ["", "", "", ""], answer: 0 })} />{t("quizEdit.choice")}</label>
            <label className="flex items-center gap-1"><input type="radio" checked={!q.options} onChange={() => set(i, { options: undefined, answer: "" })} />{t("quizEdit.open")}</label>
          </div>
          {q.options ? (
            <div className="space-y-1.5">
              {q.options.map((o, k) => (
                <div key={k} className="flex items-center gap-2">
                  <input type="radio" name={`ans-${i}`} checked={q.answer === k} onChange={() => set(i, { answer: k })} aria-label={t("quizEdit.correct", { n: k + 1 })} />
                  <Input dir="auto" value={o} onChange={(e) => set(i, { options: q.options!.map((x, j) => (j === k ? e.target.value : x)) })} placeholder={t("quizEdit.option", { n: k + 1 })} aria-label={t("quizEdit.option", { n: k + 1 })} />
                </div>
              ))}
              <p className="text-[11px] text-slate-500">{t("quizEdit.markCorrect")}</p>
              {q.options.length < 6 && <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => set(i, { options: [...q.options!, ""] })}><AppIcon n="plus" /> {t("quizEdit.addOption")}</button>}
            </div>
          ) : (
            <Textarea rows={2} dir="auto" value={String(q.answer)} onChange={(e) => set(i, { answer: e.target.value })} placeholder={t("quizEdit.answer")} aria-label={t("quizEdit.answer")} />
          )}
          <Textarea rows={2} dir="auto" value={q.explain} onChange={(e) => set(i, { explain: e.target.value })} placeholder={t("quizEdit.explain")} aria-label={t("quizEdit.explain")} />
          {qs.length > 1 && <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => setQs((l) => l.filter((_, k) => k !== i))}><AppIcon n="x" /> {t("quizEdit.remove")}</button>}
        </fieldset>
      ))}
      {bad.length > 0 && <Alert tone="error">{t("quizEdit.fix")}</Alert>}
      {!title.trim() && bad.length === 0 && <p className="text-xs text-slate-500">{t("quizEdit.needName")}</p>}
      <div className="flex flex-wrap gap-2">
        {qs.length < 30 && <Button variant="subtle" onClick={() => setQs((l) => [...l, blank()])}><AppIcon n="plus" /> {t("quizEdit.addQ")}</Button>}
        <Button onClick={save} disabled={!title.trim()}><AppIcon n="save" /> {t("quizEdit.save")}</Button>
        <Button variant="ghost" onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    </Card>
  );
}
