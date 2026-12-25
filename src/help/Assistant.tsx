/**
 * "Havruta helper": a small chat panel that answers how-to questions from the built-in articles,
 * fully offline. Confident answers show the steps and a button that opens the right screen;
 * unsure ones offer close matches, topics, and the contact options.
 */
import "./assistant.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { KB, KB_CATS, type KbArticle, type KbCat } from "./kb";
import { HelpIndex, type Answer } from "./search";
import { StuckActions } from "../components/StuckHelp";
import { useFocusTrap } from "../components/useFocusTrap";
import { Input } from "../components/ui";
import { askAi } from "../chat/open";
import { AppIcon } from "../components/ui/AppIcons";

type Turn = { id: number; q: string; a: Answer } | { id: number; cat: KbCat } | { id: number; article: KbArticle };
const POPULAR = ["connect", "phone", "exams", "hide-course", "ics", "backup", "pin", "room"];

/** Open a screen and briefly light up the control the article talks about. */
export function goTo(a: KbArticle) {
  if (a.target?.startsWith("set-")) { sessionStorage.setItem("havruta.scrollTo", a.target); setTimeout(() => dispatchEvent(new Event("havruta:settings-jump")), 50); }
  if (a.route && location.hash !== a.route) location.hash = a.route;
  if (!a.target || a.target.startsWith("set-")) return;
  let n = 0;
  const look = () => {
    const el = [...document.querySelectorAll<HTMLElement>(`[data-tour="${a.target}"]`)].find((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed");
    if (!el) { if (++n < 30) setTimeout(look, 100); return; }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.remove("help-flash"); void el.offsetWidth; el.classList.add("help-flash");
    setTimeout(() => el.classList.remove("help-flash"), 2600);
  };
  setTimeout(look, 150);
}

export default function Assistant({ info, onClose }: { info: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "he" ? "he" : "en";
  const index = useMemo(() => new HelpIndex(KB, lang), [lang]);
  const [tab, setTab] = useState<"ask" | "contact">("ask");
  const [q, setQ] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  useFocusTrap(box, true, onClose);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); }, [turns]);
  useEffect(() => { if (tab === "ask") input.current?.focus(); }, [tab]);

  const L = (a: KbArticle) => (lang === "he" ? a.he : a.en);
  const push = (x: Omit<Turn, "id">) => setTurns((ts) => [...ts, { id: nextId.current++, ...x } as Turn].slice(-12));
  const ask = (text: string) => { const s = text.trim(); if (!s) return; push({ q: s, a: index.search(s) }); setQ(""); };
  const open = (a: KbArticle) => push({ article: a });
  const take = (a: KbArticle) => { onClose(); goTo(a); };

  const Card = ({ a, main }: { a: KbArticle; main?: boolean }) => (
    <div className={`rounded-xl border bg-white p-3 ${main ? "border-slate-300 shadow-sm" : "border-slate-200"}`}>
      <p className="font-semibold text-slate-900"><span aria-hidden><AppIcon n={a.icon} /></span> {L(a).t}</p>
      <ol className="mt-1.5 list-decimal space-y-1 ps-5 text-sm leading-relaxed text-slate-700">
        {L(a).s.split(" | ").map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      {a.route && <button type="button" onClick={() => take(a)} className="mt-2.5 min-h-9 rounded-lg bg-brand-700 px-3 text-sm font-semibold text-white hover:bg-brand-800">{t("help.take")}</button>}
    </div>
  );
  const Chip = ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) => (
    <button type="button" onClick={onClick} className="min-h-9 rounded-full border border-slate-200 bg-white px-3 text-start text-sm text-slate-700 transition hover:border-brand-300 hover:bg-brand-50">{children}</button>
  );
  const Cats = () => <div className="flex flex-wrap gap-1.5">{KB_CATS.map((c) => <Chip key={c} onClick={() => push({ cat: c })}>{t(`help.cats.${c}`)}</Chip>)}</div>;

  const answer = (turn: Extract<Turn, { a: Answer }>) => {
    const { a } = turn;
    return (
      <div className="space-y-2">
        {a.tier === "high" && <><Card a={a.hits[0].a} main />
          {a.hits.length > 1 && <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">{t("help.related")} {a.hits.slice(1, 3).map((h) => <Chip key={h.a.id} onClick={() => open(h.a)}><AppIcon n={h.a.icon} /> {L(h.a).t}</Chip>)}</div>}</>}
        {a.tier === "medium" && <><p className="text-sm text-slate-600">{t("help.maybe")}</p>
          <div className="flex flex-col gap-1.5">{a.hits.slice(0, 3).map((h) => <Chip key={h.a.id} onClick={() => open(h.a)}><AppIcon n={h.a.icon} /> {L(h.a).t}</Chip>)}</div></>}
        {a.tier === "low" && <><p className="text-sm text-slate-600">{t("help.notSure")}</p><Cats /></>}
        {a.tier !== "high" && <button type="button" onClick={() => { onClose(); askAi({ place: "help", seed: turn.q }); }} className="me-1.5 min-h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"><AppIcon n="sparkles" /> {t("chat.askAi")}</button>}
        {(a.contact || a.tier === "low") && (
          <button type="button" onClick={() => setTab("contact")} className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"><AppIcon n="chat" /> {t("help.toContact")}</button>
        )}
      </div>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-end sm:justify-end sm:bg-transparent sm:p-5 print:hidden" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="help-title" tabIndex={-1}
        className="flex h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-slate-50 shadow-xl ring-1 ring-slate-200 sm:h-[min(38rem,calc(100dvh-2.5rem))] sm:w-[25rem] sm:rounded-2xl">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-lg"><AppIcon n="compass" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="help-title" className="font-bold text-slate-900">{t("help.title")}</h2>
            <p className="text-xs text-slate-500">{t("help.sub")}</p>
          </div>
          <button type="button" onClick={onClose} className="min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>
        </div>
        <div role="tablist" className="flex gap-1 border-b border-slate-200 bg-white px-3 pb-2">
          {(["ask", "contact"] as const).map((id) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`min-h-9 flex-1 rounded-lg text-sm font-medium transition ${tab === id ? "bg-brand-50 text-brand-800" : "text-slate-500 hover:bg-slate-100"}`}>{t(`help.tab.${id}`)}</button>
          ))}
        </div>
        {tab === "contact" ? (
          <div className="flex-1 space-y-3 overflow-y-auto p-4"><p className="text-sm text-slate-600">{t("feedback.body")}</p><StuckActions info={info} /></div>
        ) : (
          <>
            <div ref={list} className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
              <div className="space-y-2">
                <p className="text-sm text-slate-700">{t("help.hello")}</p>
                <p className="text-xs font-semibold text-slate-500">{t("help.popular")}</p>
                <div className="flex flex-wrap gap-1.5">{POPULAR.map((id) => KB.find((a) => a.id === id)!).map((a) => <Chip key={a.id} onClick={() => open(a)}><AppIcon n={a.icon} /> {L(a).t}</Chip>)}</div>
                <p className="pt-1 text-xs font-semibold text-slate-500">{t("help.topics")}</p>
                <Cats />
              </div>
              {turns.map((turn) => (
                <div key={turn.id} className="space-y-2">
                  {"q" in turn && <p className="ms-auto w-fit max-w-[85%] rounded-2xl rounded-ee-md bg-brand-700 px-3 py-2 text-sm text-white" dir="auto">{turn.q}</p>}
                  {"q" in turn && answer(turn)}
                  {"cat" in turn && <><p className="text-sm font-semibold text-slate-700">{t(`help.cats.${turn.cat}`)}</p>
                    <div className="flex flex-col gap-1.5">{KB.filter((a) => a.cat === turn.cat).map((a) => <Chip key={a.id} onClick={() => open(a)}><AppIcon n={a.icon} /> {L(a).t}</Chip>)}</div></>}
                  {"article" in turn && <Card a={turn.article} main />}
                </div>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2 border-t border-slate-200 bg-white p-3" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
              <Input ref={input} value={q} onChange={(e) => setQ(e.target.value)} dir="auto" placeholder={t("help.placeholder")} aria-label={t("help.placeholder")} className="min-h-11 min-w-0 flex-1" />
              <button type="submit" disabled={!q.trim()} className="min-h-11 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white disabled:opacity-40">{t("help.send")}</button>
            </form>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
