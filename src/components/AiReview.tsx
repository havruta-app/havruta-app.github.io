/** AI suggestions beside the grade: says what will be sent and why something can't work, never fails in silence. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Account } from "../db/db";
import { isDemo } from "../demo/mode";
import { estimateChatCost, getLlmSettings, keyName, type LlmSettings } from "../llm/client";
import { vault } from "../crypto/vault";
import type { Rubric } from "../staff/grading";
import type { SubFile } from "../staff/openFile";
import { ReviewError, askReview, blocked, buildPrompt, gather, problemOf, reviewLang, sampleReview, seesPictures, type AiProblem, type Material, type Point, type Review } from "../staff/aiReview";
import { scrubPII } from "../staff/pii";
import { reviews } from "../staff/session";
import { Alert, Button } from "./ui";
import { AppIcon } from "./ui/AppIcons";
import { toast } from "./fx";

type Stage = { at: "idle" } | { at: "reading" } | { at: "ready"; cost: { input: number; usd: number; known: boolean } } | { at: "asking"; n: number } | { at: "error"; problem: AiProblem; detail?: string };

export function AiReview({ id, course, text, files, account, rubric, names, onInsert, onPin }: {
  id: string; course: string; text: string; files: SubFile[]; account?: Account; rubric: Rubric; names: string[]; onInsert: (s: string) => void; onPin: (p: Point) => void;
}) {
  const { t, i18n } = useTranslation();
  const [stage, setStage] = useState<Stage>({ at: "idle" });
  const [review, setReview] = useState<Review | undefined>(() => reviews.get(id));
  const [llm, setLlm] = useState<{ s: LlmSettings; key: boolean } | null>(null);
  const ctl = useRef<AbortController | null>(null), mat = useRef<Material | null>(null);
  const nothing = !text.trim() && !files.length;
  useEffect(() => { void (async () => { const s = await getLlmSettings(); setLlm({ s, key: !!(await vault.get(keyName(s.provider)).catch(() => null)) }); })(); }, []);
  // Another student opened: stop asking about this one.
  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => { mat.current = null; }, [text, files]);

  const pictures = !llm || seesPictures(llm.s), lang = () => reviewLang(course, mat.current?.parts.map((p) => p.text).join(" ").slice(0, 3000) ?? "", i18n.language);
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    ctl.current?.abort();
    const c = (ctl.current = new AbortController());
    try { await fn(c.signal); } catch (e) { if (!c.signal.aborted) setStage({ at: "error", ...problemOf(e) }); }
  };
  const read = async (signal: AbortSignal) => {
    if (mat.current) return mat.current;
    setStage({ at: "reading" });
    const m = await gather({ text, files, account, pictures: pictures || isDemo(), clean: (s) => scrubPII(s, names).text, signal });
    if (signal.aborted) throw new DOMException("stopped", "AbortError");
    return (mat.current = m);
  };
  const done = (r: Review) => { reviews.set(id, r); setReview(r); setStage({ at: "idle" }); };
  const send = () => run(async (signal) => {
    const m = await read(signal);
    setStage({ at: "asking", n: 0 });
    done(await askReview(m, rubric, { course, lang: lang(), signal, onText: (n) => { if (!signal.aborted) setStage({ at: "asking", n }); } }));
  });
  const start = () => run(async (signal) => {
    const m = await read(signal);
    if (isDemo()) {
      setStage({ at: "asking", n: 0 });
      await new Promise((r) => setTimeout(r, 900));
      if (!signal.aborted) done(sampleReview(m, lang() === "he"));
      return;
    }
    const why = blocked(m, pictures);
    if (why) throw new ReviewError(why);
    const { system, prompt } = buildPrompt(m, rubric, { course, lang: lang() });
    const cost = await estimateChatCost({ system, turns: [{ role: "user", text: prompt, attachments: m.shots.map((s) => s.file) }] }, 1200);
    if (!signal.aborted) setStage({ at: "ready", cost });
  });
  const cancel = () => { ctl.current?.abort(); setStage({ at: "idle" }); };
  const copy = (s: string) => void navigator.clipboard?.writeText(s).then(() => toast(t("md.copied")), () => {});
  const link = "min-h-8 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50";
  const settings = <a href="#/settings" onClick={() => sessionStorage.setItem("havruta.scrollTo", "set-ai")} className="font-medium text-brand-700 underline">{t("aiRev.toSettings")}</a>;
  const m = mat.current, busy = stage.at === "reading" || stage.at === "asking";

  const row = (p: Point, kind: "good" | "bad") => (
    <li key={p.text} className="flex items-start gap-2 text-sm">
      <span className={kind === "good" ? "text-emerald-600" : "text-red-600"}><AppIcon n={kind === "good" ? "checkCircle" : "xCircle"} /></span>
      <span className="min-w-0 flex-1" dir="auto">{p.page && <span className="pill pill-quiet me-1">{t("aiRev.page", { n: p.page })}</span>}{p.quote && <><code dir="ltr" className="rounded bg-slate-100 px-1 text-xs">{p.quote}</code>{" "}</>}{p.text}{p.points && <>{" "}<bdi dir="ltr" className="font-semibold text-red-700">−{p.points}</bdi></>}</span>
      <button type="button" onClick={() => onPin(p)} aria-label={t("aiRev.addPoint")} title={t("aiRev.addPoint")} className="mk-btn -my-1 shrink-0 text-slate-500 hover:bg-slate-100"><AppIcon n="plus" /></button>
    </li>
  );
  return (
    <section className="rounded-xl bg-white p-3 ring-1 ring-slate-200" aria-label={t("aiRev.title")} data-testid="ai-review">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold"><AppIcon n="sparkles" /> {t("aiRev.title")}</h4>
        {review?.demo && <span className="pill pill-warn"><AppIcon n="flask" /> {t("aiRev.sample")}</span>}
        {!busy && stage.at !== "ready" && !(llm && !llm.key && !isDemo()) && (review
          ? <button type="button" className={`${link} ms-auto`} onClick={() => void (isDemo() ? start() : send())}><AppIcon n="refresh" /> {t("aiRev.again")}</button>
          : <Button variant="subtle" className="ms-auto !py-1 text-xs" onClick={() => void start()} disabled={nothing || !llm}>{t("aiRev.start")}</Button>)}
      </div>
      <div aria-live="polite">
        {llm && !llm.key && !isDemo() && <p className="mt-2 text-xs text-slate-600">{t("aiRev.noKey")} {settings}</p>}
        {nothing && <p className="mt-2 text-xs text-slate-500">{t("aiRev.nothing")}</p>}
        {!nothing && stage.at === "idle" && !review && (isDemo() || llm?.key) && <p className="mt-1.5 text-xs text-slate-500">{t("aiRev.intro")}</p>}
        {busy && (
          <div className="mt-2 flex items-center gap-2 text-sm text-slate-600">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand-600" />
            <span className="min-w-0 flex-1">{stage.at === "reading" ? t("aiRev.reading") : stage.n ? t("aiRev.writing") : t("aiRev.thinking")}</span>
            <button type="button" className={link} onClick={cancel}>{t("aiRev.cancel")}</button>
          </div>
        )}
        {stage.at === "ready" && m && (
          <div className="mt-2 space-y-2 text-xs text-slate-700">
            <p><b>{t("aiRev.willSend")}</b> {[m.parts.length ? t("aiRev.sendText") : "", m.shots.length ? t("aiRev.sendPics", { count: m.shots.length }) : ""].filter(Boolean).join(" · ")}. {stage.cost.known ? t("aiRev.cost", { tokens: stage.cost.input.toLocaleString(), usd: stage.cost.usd < 0.01 ? "0.01" : stage.cost.usd.toFixed(2) }) : t("aiRev.tokens", { tokens: stage.cost.input.toLocaleString() })}</p>
            {m.shots.length > 0 && <p className="text-amber-800">{t("aiRev.picsNames")}</p>}
            {m.scanned > m.shots.length && <p className="text-amber-800">{t(pictures ? "aiRev.moreScans" : "aiRev.someScans", { count: m.scanned - m.shots.length })}</p>}
            {m.cut && <p className="text-amber-800">{t("aiRev.cut")}</p>}
            {m.unread.length > 0 && <p className="break-words text-amber-800">{t("aiRev.unread", { list: m.unread.slice(0, 5).join(", ") })}</p>}
            <p>{t("grading.aiPolicy")}</p>
            <div className="flex gap-2"><Button className="!py-1.5 text-xs" onClick={() => void send()}>{t("aiRev.send")}</Button><Button variant="subtle" className="!py-1.5 text-xs" onClick={cancel}>{t("aiRev.cancel")}</Button></div>
          </div>
        )}
        {stage.at === "error" && (
          <div className="mt-2 space-y-2">
            <Alert tone="warn">{t(`aiRev.err.${stage.problem}`)}{stage.detail && <span className="mt-1 block break-words text-xs opacity-80" dir="ltr">{stage.detail}</span>}{["noKey", "badKey", "budget", "textOnly"].includes(stage.problem) && <> {settings}</>}</Alert>
            {stage.problem !== "empty" && <Button variant="subtle" className="!py-1 text-xs" onClick={() => void (mat.current ? send() : start())}><AppIcon n="refresh" /> {t("aiRev.retry")}</Button>}
          </div>
        )}
        {review && !busy && stage.at !== "ready" && (
          <div className="mt-2 space-y-3" data-testid="ai-result">
            {review.summary && <p className="text-sm" dir="auto">{review.summary}</p>}
            {review.strengths.length > 0 && <div><h5 className="mb-1 text-xs font-semibold text-slate-600">{t("aiRev.strengths")}</h5><ul className="space-y-1.5">{review.strengths.map((p) => row(p, "good"))}</ul></div>}
            {review.issues.length > 0 && <div><h5 className="mb-1 text-xs font-semibold text-slate-600">{t("aiRev.issues")}</h5><ul className="space-y-1.5">{review.issues.map((p) => row(p, "bad"))}</ul></div>}
            {review.feedback && (
              <div className="rounded-lg bg-slate-50 p-2.5">
                <h5 className="mb-1 text-xs font-semibold text-slate-600">{t("aiRev.feedback")}</h5>
                <p className="whitespace-pre-wrap text-sm" dir="auto">{review.feedback}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button className="!py-1 text-xs" onClick={() => onInsert(review.feedback)}><AppIcon n="plus" /> {t("aiRev.insert")}</Button>
                  <button type="button" className={link} onClick={() => copy(review.feedback)}><AppIcon n="copy" /> {t("md.copy")}</button>
                </div>
              </div>
            )}
            <p className="text-[11px] text-slate-500">{t("aiRev.check")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
