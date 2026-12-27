/**
 * #/s/u/<payload>: a shared cheat sheet, deck or quiz, usable at once with no PIN, no Moodle and no account.
 * Nothing here touches the vault or the database; "Save to my Havruta" hands the item to the import flow.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Markdown } from "../components/Markdown";
import { SheetPaper, usePrintSheet } from "../components/SheetPaper";
import { Alert, Button, Card } from "../components/ui";
import { go } from "../components/hooks";
import { cramNext, expandCloze, hasCloze } from "../study/srs";
import { whatsappUrl } from "../social/share";
import { decodeItem, relayShareUrl, shareUrl } from "./codec";
import { scoreQuiz, type SharedChapters, type SharedDeck, type SharedItem, type SharedQuiz, type SharedSheet } from "./payload";
import { formatTime, jumpUrl } from "../study/chapterLinks";
import { keepPending } from "./pending";
import { lazy, Suspense } from "react";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
const StarterCard = lazy(() => import("./StarterCard"));
const FreeWindows = lazy(() => import("../schedule/FreeWindows"));

/** Instagram, Facebook and Line open links in their own browser, where printing and saving often don't work. */
const IN_APP = typeof navigator !== "undefined" && /Instagram|FBAN|FBAV|Line\/|WhatsApp/.test(navigator.userAgent);

const LiveGuest = lazy(() => import("./LiveGuest"));
export default function GuestView({ route }: { route: string[] }) {
  if (route[1] === "q" || route[1] === "p") return <Suspense fallback={null}><LiveGuest key={route[2]} kind={route[1]} refStr={route[2] ?? ""} /></Suspense>;
  return <ItemView route={route} />;
}
function ItemView({ route }: { route: string[] }) {
  const { t } = useTranslation();
  const kind = route[1], ref = route[2] ?? "";
  const [item, setItem] = useState<SharedItem | null>(null);
  const [payload, setPayload] = useState("");
  const [err, setErr] = useState("");
  const [cantKeep, setCantKeep] = useState(false);
  useEffect(() => {
    let live = true;
    setItem(null); setCantKeep(false); setErr(""); setPayload("");
    if (!ref || (kind !== "u" && kind !== "n")) { setErr("BAD_FORMAT"); return; }
    // A large item is fetched from the relays first (and decrypted with the key in the link).
    const raw = kind === "u" ? Promise.resolve(ref) : import("./relay").then((m) => m.fetchShare(ref));
    raw.then(async (p) => { const i = await decodeItem(p); if (live) { setPayload(p); setItem(i); } })
      .catch((e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [kind, ref]);

  if (err) return (
    <div className="mx-auto max-w-md space-y-3">
      <Alert tone="error">{t(err === "TOO_LARGE" ? "shared.errLarge" : err === "NO_DECOMPRESS" ? "shared.errBrowser" : err === "GONE" ? "shared.errGone" : "shared.errBad")}</Alert>
      <Button variant="subtle" onClick={() => go("about")}>{t("shared.whatIs")}</Button>
    </div>
  );
  if (!item) return <p className="text-center text-sm text-slate-500" aria-live="polite">{t("shared.opening")}</p>;

  if (item.t === "free") return (
    <div className="mx-auto max-w-6xl space-y-4 pb-10">
      {IN_APP && <Alert tone="info">{t("shared.inApp")}</Alert>}
      <h1 className="text-2xl font-extrabold text-brand-800" dir="auto">{t("free.guestTitle", { name: item.name })}</h1>
      <Suspense fallback={<p className="text-sm text-slate-500">{t("shared.opening")}</p>}><FreeWindows initial={[item]} guest /></Suspense>
    </div>
  );
  const link = kind === "n" ? relayShareUrl(ref) : shareUrl(payload);
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-28">
      {IN_APP && <Alert tone="info">{t("shared.inApp")}</Alert>}
      <header className="space-y-1">
        <p className="text-xs font-medium text-brand-700">{t(`shared.kind.${item.t}`)}{item.course && ` · ${item.course}`}</p>
        <h1 className="text-2xl font-extrabold text-brand-800" dir="auto">{item.title || t(`shared.kind.${item.t}`)}</h1>
      </header>
      {item.t === "cheatsheet" && <SheetGuest item={item} />}
      {item.t === "deck" && <DeckGuest item={item} />}
      {item.t === "quiz" && <QuizGuest item={item} link={link} />}
      {item.t === "chapters" && <ChaptersGuest item={item} />}
      {item.t === "starter" && <Suspense fallback={null}><StarterCard item={item} /></Suspense>}
      {item.t === "rubric" && <Card><ul className="divide-y divide-slate-100 text-sm">{item.set.items.map((s, i) => <li key={i} className="flex gap-3 py-2"><span className="min-w-0 flex-1 break-words" dir="auto">{s.text}{s.cat && <span className="block text-xs text-slate-500">{s.cat}</span>}</span><bdi dir="ltr" className="font-semibold tabular-nums">{s.pts > 0 ? `+${s.pts}` : s.pts}</bdi></li>)}</ul></Card>}
      {createPortal(
      <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-sm text-slate-700">{t("shared.cta")}</p>
          {cantKeep && <p role="alert" className="w-full text-sm text-amber-800">{t("shared.cantKeep")}</p>}
          <Button onClick={() => { if (keepPending(payload)) go(""); else setCantKeep(true); }}><AppIcon n="save" /> {t("shared.save")}</Button>
        </div>
      </div>,
        document.body,
      )}
    </div>
  );
}

/** Recordings with their chapters: a tap opens the video at that moment, or copies the time when the player can't. */
function ChaptersGuest({ item }: { item: SharedChapters }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState("");
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{t("rec.guestHint")}</p>
      {item.recs.map((r, i) => (
        <Card key={i} className="space-y-2">
          <h2 className="break-words font-semibold" dir="auto"><AppIcon n="video" /> {r.url ? <a className="text-brand-700 hover:underline" href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a> : r.name}</h2>
          {r.url && <p className="text-xs text-slate-500" dir="ltr">{new URL(r.url).hostname}</p>}
          <ul className="space-y-1 text-sm">
            {r.marks.map((m, k) => {
              const url = r.url && jumpUrl(r.url, m.t), id = `${i}.${k}`;
              const time = <bdi dir="ltr" className="shrink-0 rounded bg-slate-100 px-1.5 text-xs tabular-nums">{formatTime(m.t)}</bdi>;
              const text = <span className="min-w-0 break-words" dir="auto">{m.title}{m.note && <span className="block text-xs text-slate-500">{m.note}</span>}</span>;
              const cls = "flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-start hover:bg-slate-50";
              return <li key={id}>{url ? <a className={cls} href={url} target="_blank" rel="noopener noreferrer">{time}{text}</a>
                : <button type="button" className={cls} onClick={() => { void navigator.clipboard?.writeText(formatTime(m.t)).then(() => setCopied(id), () => {}); }}>{time}{text}{copied === id && <span className="text-xs text-emerald-700">{t("common.copied")}</span>}</button>}</li>;
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function SheetGuest({ item }: { item: SharedSheet }) {
  const { t } = useTranslation();
  usePrintSheet(8);
  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button onClick={() => { try { window.print(); } catch { /* the in-app browser has no printing */ } }}><AppIcon n="printer" /> {t("shared.print")}</Button>
        <p className="text-xs text-slate-500">{t("shared.printHint")}</p>
      </div>
      <SheetPaper title={item.title || item.course || ""} groups={item.groups} cols={item.cols} pt={item.pt} margin={8} dir={item.dir} titles={item.titles} fit />
    </div>
  );
}

/** Practise a shared deck "exam tomorrow" style: until each card is known once. Swipe or tap. */
function DeckGuest({ item }: { item: SharedDeck }) {
  const { t } = useTranslation();
  const all = useMemo(() => item.cards.flatMap((c, i) => (hasCloze(c.f) ? expandCloze(c.f, c.b).map((x, k) => ({ id: `${i}.${k}`, ...x })) : [{ id: `${i}`, front: c.f, back: c.b }])), [item]);
  const [queue, setQueue] = useState(all);
  const [flipped, setFlipped] = useState(false);
  const [tries, setTries] = useState(0);
  const touch = useRef<number | null>(null);
  const c = queue[0];
  const answer = (knew: boolean) => { setTries((n) => n + 1); setFlipped(false); setQueue((q) => cramNext(q, knew)); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); setFlipped((f) => !f); }
      else if (flipped && (e.key === "1" || e.key === "ArrowDown")) answer(false);
      else if (flipped && (e.key === "2" || e.key === "ArrowUp")) answer(true);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  });
  if (!c) return (
    <Card className="space-y-3 text-center">
      <IconBadge n="party" tone="amber" size={56} />
      <p className="font-semibold">{t("study.cards.cramDone", { count: all.length, tries: t("study.cards.tries", { count: tries }) })}</p>
      <Button onClick={() => { setQueue(all); setTries(0); }}><AppIcon n="refresh" /> {t("shared.again")}</Button>
    </Card>
  );
  return (
    <Card className="space-y-3">
      <p className="text-sm text-slate-500" aria-live="polite"><AppIcon n="flame" /> {t("study.cards.cramLeft", { count: queue.length, total: all.length })}</p>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-amber-500 transition-all" style={{ width: `${((all.length - queue.length) / all.length) * 100}%` }} /></div>
      <button type="button" className="min-h-48 w-full touch-pan-y rounded-2xl border border-amber-200 bg-white p-5 text-center shadow-sm transition hover:shadow"
        onClick={() => setFlipped(!flipped)} aria-label={t("study.cards.flip")}
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          const x0 = touch.current; touch.current = null;
          if (x0 === null || !flipped) return;
          const dx = e.changedTouches[0].clientX - x0;
          if (Math.abs(dx) > 60) { e.preventDefault(); answer(dx > 0); }
        }}>
        <Markdown text={flipped ? c.back || c.front : c.front} className="text-base" />
        {!flipped && <p className="mt-3 text-xs text-slate-400">{t("study.cards.tapToFlip")}</p>}
      </button>
      {flipped && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="subtle" onClick={() => answer(false)}><AppIcon n="refresh" /> {t("study.cards.cramAgain")}</Button>
            <Button onClick={() => answer(true)}><AppIcon n="check" /> {t("study.cards.cramKnew")}</Button>
          </div>
          <p className="text-center text-xs text-slate-400">{t("shared.swipeHint")}</p>
        </>
      )}
    </Card>
  );
}

/** One question at a time with instant feedback, then the score and a WhatsApp challenge. */
export function QuizGuest({ item, link }: { item: SharedQuiz; link: string }) {
  const { t } = useTranslation();
  const qs = item.qs;
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<(number | boolean | null)[]>(() => qs.map(() => null));
  const [shown, setShown] = useState(false);
  const done = i >= qs.length;
  const pick = (v: number | boolean) => { if (shown && qs[i].options) return; setPicks((p) => p.map((x, k) => (k === i ? v : x))); if (qs[i].options) setShown(true); };
  if (done) {
    const s = scoreQuiz(qs, picks);
    const msg = t("shared.challengeMsg", { score: s.correct, total: s.total, course: item.course || item.title || "" });
    return (
      <Card className="space-y-3 text-center">
        <p className="text-4xl" aria-hidden>{s.correct === s.total ? <AppIcon n="medal" /> : s.correct >= s.total * 0.7 ? <AppIcon n="thumb" /> : <AppIcon n="book" />}</p>
        <p className="text-xl font-bold" aria-live="polite">{t("study.quiz.score", { score: s.correct, total: s.total })}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {link && <a className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 font-semibold text-white" href={whatsappUrl(`${msg} ${link}`)} target="_blank" rel="noopener noreferrer"><AppIcon n="chat" /> {t("shared.challenge")}</a>}
          <Button variant="subtle" onClick={() => { setI(0); setPicks(qs.map(() => null)); setShown(false); }}><AppIcon n="refresh" /> {t("shared.again")}</Button>
        </div>
        <ol className="space-y-1 text-start text-sm">
          {qs.map((q, k) => <li key={k} className="flex gap-2"><span aria-hidden>{s.right[k] ? <AppIcon n="checkCircle" /> : <AppIcon n="xCircle" />}</span><span className="sr-only">{s.right[k] ? t("shared.right") : t("shared.wrong")}</span><Markdown text={q.q} /></li>)}
        </ol>
      </Card>
    );
  }
  const q = qs[i];
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{t("study.quiz.q", { n: i + 1 })} / {qs.length}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-600 transition-all" style={{ width: `${(i / qs.length) * 100}%` }} /></div>
      <Markdown text={q.q} className="text-base" />
      {q.options ? (
        <div className="grid gap-2" role="radiogroup">
          {q.options.map((o, k) => {
            const picked = picks[i] === k, right = shown && k === q.answer, wrong = shown && picked && k !== q.answer;
            return (
              <button key={k} type="button" role="radio" aria-checked={picked} disabled={shown} onClick={() => pick(k)}
                className={`flex min-h-11 items-start gap-2 rounded-lg border p-2.5 text-start text-sm transition ${right ? "border-emerald-400 bg-emerald-50" : wrong ? "border-red-300 bg-red-50" : picked ? "border-brand-400" : "border-slate-200 hover:bg-slate-50"}`}>
                <span aria-hidden>{right ? <AppIcon n="checkCircle" /> : wrong ? <AppIcon n="xCircle" /> : <AppIcon n="circle" />}</span><Markdown text={o} />
              </button>
            );
          })}
        </div>
      ) : !shown ? (
        <Button variant="subtle" onClick={() => setShown(true)}><AppIcon n="eye" /> {t("shared.reveal")}</Button>
      ) : (
        <div className="space-y-2 text-sm">
          <div className="rounded-lg bg-slate-50 p-2"><Markdown text={String(q.answer)} /></div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant={picks[i] === true ? "primary" : "subtle"} onClick={() => pick(true)}><AppIcon n="check" /> {t("study.quiz.gotIt")}</Button>
            <Button variant={picks[i] === false ? "primary" : "subtle"} onClick={() => pick(false)}><AppIcon n="x" /> {t("study.quiz.missedIt")}</Button>
          </div>
        </div>
      )}
      {shown && q.explain && <div className="rounded-lg bg-sky-50 p-2 text-sm text-sky-900"><Markdown text={q.explain} /></div>}
      {shown && (q.options || picks[i] !== null) && <Button onClick={() => { setI(i + 1); setShown(false); }}>{i + 1 < qs.length ? t("shared.next") : t("shared.finish")}</Button>}
    </Card>
  );
}
