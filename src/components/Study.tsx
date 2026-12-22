/**
 * "Study from the material" tab of a course: read files into a local index, then ask questions with
 * page citations, make flashcards (spaced repetition) and practice quizzes with the student's own AI key.
 * Files are read in the browser; only the passages a question needs are sent to the AI provider.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ShowMore, usePaged } from "./ShowMore";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type StudyDoc } from "../db/db";
import { LlmError, estimateChatCost, streamChat } from "../llm/client";
import { addDocument, findInCourse, materialFor, removeDocument, sourcesBlock, studyPrompts, toggleHebrewFix, type Hit } from "../study";
import { kindOf, MAX_FILE_BYTES } from "../study/extract";
import { ankiTsv, cramNext, cramQueue, newCard, parseAnki, parseJsonArray, review, toCards, validCards, validQuiz, type Card as FlashCard, type CramFilter, type Grade, type ImportedCard, type QuizQ } from "../study/srs";
import { CiteContext, Markdown } from "./Markdown";
import { CitationPanel, type CiteTarget } from "./CitationPanel";
import { parseSourceRef } from "../study/cite";
import { Alert, Button, Card, Input, Select, Tabs, Textarea, errMsg } from "./ui";
import { toast } from "./fx";
import type { FileSource } from "./AiChat";
import { ShareButton } from "../share/ShareButton";
import { QuizEditor } from "./QuizEditor";
import { deleteQuiz, listQuizzes, saveQuiz, type SavedQuiz } from "../study/quizzes";
import { AppIcon, IconBadge } from "./ui/AppIcons";
import "./flip.css";

type Sub = "ask" | "cards" | "quiz";

function useLlmError() {
  const { t } = useTranslation();
  return (e: unknown) => (e instanceof LlmError
    ? e.code === "NO_KEY" ? t("ai.noKey") : e.code === "BUDGET" ? t("ai.budget") : e.code === "REFUSAL" ? t("ai.refusal") : e.message
    : errMsg(e));
}

/** One citation panel per view; `openRef` opens it from a "file, p. N" reference. */
function useCite(courseId: string) {
  const [target, setTarget] = useState<CiteTarget | null>(null);
  const openRef = (ref?: string) => { const p = parseSourceRef(ref); if (p) setTarget({ courseId, ...p }); };
  const panel = target ? <CitationPanel target={target} onClose={() => setTarget(null)} /> : null;
  return { panel, open: setTarget, openRef };
}

/** A source reference that opens the citation panel when it can be found, plain text otherwise. */
function SourceRef({ text, onOpen }: { text: string; onOpen: (ref: string) => void }) {
  const { t } = useTranslation();
  if (!parseSourceRef(text)) return <bdi>{text}</bdi>;
  return <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(text); }} className="text-brand-700 underline decoration-dotted hover:text-brand-900" title={t("cite.source")}><AppIcon n="file" /> <bdi>{text}</bdi></button>;
}

const money = (usd: number) => (usd < 0.01 ? "<$0.01" : `~$${usd.toFixed(2)}`);

export function StudyTab({ courseId, files, courseName = "" }: { courseId: string; files: FileSource[]; courseName?: string }) {
  const { t } = useTranslation();
  const docs = useLiveQuery(() => db.studyDocs.where("courseId").equals(courseId).sortBy("addedAt"), [courseId]) ?? [];
  const [sub, setSub] = useState<Sub>("ask");
  return (
    <div className="space-y-4">
      <Materials courseId={courseId} files={files} docs={docs} />
      {/* Cards and quizzes work without material (import, own, saved); asking and AI generation need indexed files. */}
      <Tabs value={!docs.length && sub === "ask" ? "cards" : sub} onChange={setSub} items={[
        ...(docs.length ? [{ id: "ask" as const, label: t("study.ask.tab"), icon: "help" }] : []),
        { id: "cards", label: t("study.cards.tab"), icon: "layers" },
        { id: "quiz" as const, label: t("study.quiz.tab"), icon: "clipboard" },
      ]} />
      {docs.length > 0 && sub === "ask" && <Ask courseId={courseId} />}
      {(sub === "cards" || (!docs.length && sub === "ask")) && <Cards courseId={courseId} docs={docs} courseName={courseName} />}
      {sub === "quiz" && <Quiz courseId={courseId} docs={docs} courseName={courseName} />}
    </div>
  );
}

function Materials({ courseId, files, docs }: { courseId: string; files: FileSource[]; docs: StudyDoc[] }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const readable = files.filter((f) => kindOf(f.name));
  const have = new Set(docs.map((d) => d.title));
  const bytes = docs.reduce((n, d) => n + d.chars * 2, 0);

  async function add(name: string, load: () => Promise<Blob>, source: StudyDoc["source"]) {
    setBusy(name); setErr("");
    try { await addDocument(courseId, await load(), name, source); }
    catch (e) {
      const code = errMsg(e);
      setErr(`${name}: ${code === "TOO_BIG" ? t("study.err.tooBig", { mb: MAX_FILE_BYTES >> 20 }) : code === "UNSUPPORTED" ? t("study.err.unsupported") : /HTTP|fetch/i.test(code) ? t("study.err.download") : t("study.err.read")}`);
    } finally { setBusy(null); }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold"><AppIcon n="book" /> {t("study.materials.title")}</h2>
        <p className="text-sm text-slate-600">{t("study.materials.intro")}</p>
      </div>
      {readable.length > 0 && (
        <details className="rounded-lg border border-slate-200 p-2" open={!docs.length}>
          <summary className="cursor-pointer text-sm font-medium">{t("study.materials.fromMoodle", { count: readable.length })}</summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-auto">
            {readable.map((f) => (
              <li key={f.name} className="flex items-center gap-2 text-sm">
                <bdi className="min-w-0 flex-1 truncate">{f.name}</bdi>
                {have.has(f.name) ? <span className="text-xs text-emerald-700"><AppIcon n="check" /> {t("study.materials.added")}</span>
                  : <Button variant="subtle" disabled={!!busy} onClick={() => add(f.name, f.load, "moodle")}>{busy === f.name ? t("study.materials.reading") : t("study.materials.add")}</Button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" disabled={!!busy} onClick={() => input.current?.click()}><AppIcon n="clip" /> {t("study.materials.upload")}</Button>
        <input ref={input} type="file" hidden accept=".pdf,.pptx,.docx,.txt,.md,.py,.c,.h,.cpp,.java,.js,.ts,.json,.csv,.tex,.m,.r,.sql,.ipynb"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void add(f.name, async () => f, "upload"); }} />
        {busy && <span className="flex items-center gap-2 text-sm text-slate-600"><span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-brand-100 border-t-brand-600" />{t("study.materials.readingFile", { name: busy })}</span>}
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {docs.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {docs.map((d) => <DocRow key={d.id} d={d} />)}
        </ul>
      )}
      {docs.length > 0 && <p className="text-xs text-slate-500">{t("study.materials.storage", { kb: Math.max(1, Math.round(bytes / 1024)) })}</p>}
    </Card>
  );
}

function DocRow({ d }: { d: StudyDoc }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState("");
  const scanned = d.emptyPages > 0 && d.emptyPages >= d.pages * 0.5;
  useEffect(() => {
    if (!d.visualHebrew) return;
    void db.studyChunks.where("docId").equals(d.id).first().then((c) => setPreview(c?.text.slice(0, 160) ?? ""));
  }, [d.id, d.visualHebrew, d.fixedHebrew]);
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span aria-hidden>{d.kind === "pdf" ? <AppIcon n="file" /> : d.kind === "pptx" ? <AppIcon n="chart" /> : d.kind === "docx" ? <AppIcon n="clipboard" /> : <AppIcon n="monitor" />}</span>
        <bdi className="min-w-0 flex-1 truncate font-medium">{d.title}</bdi>
        <span className="text-xs text-slate-500">{t(d.kind === "pptx" ? "study.materials.slides" : "study.materials.pages", { count: d.pages })}</span>
        <button className="text-xs text-red-700 hover:underline" onClick={() => { if (confirm(t("study.materials.removeConfirm", { name: d.title }))) void removeDocument(d.id); }}>{t("study.materials.remove")}</button>
      </div>
      {scanned ? <Alert tone="warn">{t("study.materials.scanned", { empty: d.emptyPages, pages: d.pages })}</Alert>
        : d.emptyPages > 0 && <p className="text-xs text-amber-700">{t("study.materials.someEmpty", { count: d.emptyPages })}</p>}
      {d.visualHebrew && (
        <div className="rounded-lg bg-slate-50 p-2 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={d.fixedHebrew} onChange={() => void toggleHebrewFix(d.id)} />
            {t("study.materials.fixHebrew")}
          </label>
          {preview && <p className="mt-1 text-slate-600" dir="rtl">{preview}…</p>}
        </div>
      )}
    </li>
  );
}

function Ask({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation();
  const cite = useCite(courseId);
  const errText = useLlmError();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const system = studyPrompts.ask(i18n.language);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setAnswer(""); setErr(""); setOpen(null);
    const h = await findInCourse(courseId, q, 6);
    setHits(h);
    setCost(h.length ? (await estimateChatCost({ system, context: sourcesBlock(h), turns: [{ role: "user", text: q }] }, 900)).usd : null);
  }

  async function ask() {
    if (!hits?.length) return;
    setBusy(true); setAnswer(""); setErr("");
    abort.current = new AbortController();
    try {
      await streamChat({ system, context: sourcesBlock(hits), turns: [{ role: "user", text: q }], onText: (d) => setAnswer((a) => a + d), signal: abort.current.signal });
    } catch (e) { if (!abort.current.signal.aborted) setErr(errText(e)); }
    finally { setBusy(false); }
  }

  return (
    <Card className="space-y-3">
      <form onSubmit={find} className="flex gap-2">
        <Input className="flex-1" value={q} onChange={(e) => { setQ(e.target.value); setHits(null); }} placeholder={t("study.ask.placeholder")} aria-label={t("study.ask.placeholder")} />
        <Button type="submit" variant="subtle" disabled={!q.trim()}><AppIcon n="search" /> {t("study.ask.find")}</Button>
      </form>
      {hits && !hits.length && <Alert tone="info">{t("study.ask.noHits")}</Alert>}
      {hits && hits.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">{t("study.ask.found", { count: hits.length })}</p>
          <SourceList hits={hits} open={open} setOpen={setOpen} onPage={(h) => cite.open({ courseId, docId: h.chunk.docId, title: h.chunk.docTitle, page: h.chunk.page, chunkId: h.chunk.id })} />
          {!answer && !busy && (
            <Button onClick={ask}><AppIcon n="sparkles" /> {t("study.ask.send")}{cost !== null && ` (${money(cost)})`}</Button>
          )}
          <p className="text-xs text-slate-500">{t("study.ask.privacy")}</p>
        </div>
      )}
      {busy && !answer && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {answer && <div className="rounded-xl bg-brand-50/60 p-3"><CiteContext.Provider value={(n) => { const h = hits?.[n - 1]; if (h) cite.open({ courseId, docId: h.chunk.docId, title: h.chunk.docTitle, page: h.chunk.page, chunkId: h.chunk.id }); }}><Markdown text={answer} /></CiteContext.Provider></div>}
      {cite.panel}
      {busy && <Button variant="ghost" onClick={() => abort.current?.abort()}>{t("study.stop")}</Button>}
      {err && <Alert tone="error">{err}</Alert>}
    </Card>
  );
}

function SourceList({ hits, open, setOpen, onPage }: { hits: Hit[]; open: number | null; setOpen: (n: number | null) => void; onPage: (h: Hit) => void }) {
  const { t } = useTranslation();
  return (
    <ol className="space-y-1">
      {hits.map((h, i) => (
        <li key={h.chunk.id} className="rounded-lg border border-slate-200 text-sm">
          <button className="flex w-full items-center gap-2 p-2 text-start" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            <span className="rounded bg-slate-100 px-1.5 text-xs font-semibold">[{i + 1}]</span>
            <bdi className="min-w-0 flex-1 truncate">{h.chunk.docTitle}</bdi>
            <span className="text-xs text-slate-500">{t("study.page", { n: h.chunk.page })}</span>
          </button>
          {open === i && <div className="border-t border-slate-100 p-2"><p className="whitespace-pre-wrap text-xs text-slate-700">{h.chunk.text}</p><button type="button" onClick={() => onPage(h)} className="mt-1 text-xs font-medium text-brand-700 hover:underline"><AppIcon n="file" /> {t("study.ask.wholePage")}</button></div>}
        </li>
      ))}
    </ol>
  );
}

function DocPicker({ docs, value, onChange }: { docs: StudyDoc[]; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t("study.from")}>
      <option value="">{t("study.allDocs")}</option>
      {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
    </Select>
  );
}

/** Material for generation, the estimate, and the call itself; shared by flashcards and quizzes. */
function useGenerate(courseId: string) {
  const errText = useLlmError();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run(docId: string, system: string, expectedOut: number): Promise<string | null> {
    setBusy(true); setErr("");
    try {
      const { text } = await materialFor(courseId, docId ? [docId] : []);
      let out = "";
      await streamChat({ system, context: text, turns: [{ role: "user", text: "Go." }], onText: (d) => { out += d; } });
      return out;
    } catch (e) { setErr(errText(e)); return null; }
    finally { setBusy(false); void expectedOut; }
  }
  async function estimate(docId: string, system: string, expectedOut: number) {
    const { text, truncated } = await materialFor(courseId, docId ? [docId] : []);
    return { usd: (await estimateChatCost({ system, context: text, turns: [{ role: "user", text: "Go." }] }, expectedOut)).usd, truncated };
  }
  return { busy, err, setErr, run, estimate };
}

function Cards({ courseId, docs, courseName }: { courseId: string; docs: StudyDoc[]; courseName: string }) {
  const { t, i18n } = useTranslation();
  const cards = useLiveQuery(() => db.flashcards.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const cardPage = usePaged(cards, 50, courseId);
  const [docId, setDocId] = useState("");
  const [n, setN] = useState(12);
  const [est, setEst] = useState<{ usd: number; truncated: boolean } | null>(null);
  // The review session works on the cards that were due when it started, so grading does not reshuffle it.
  const [session, setSession] = useState<FlashCard[] | null>(null);
  const g = useGenerate(courseId);
  const system = studyPrompts.cards(i18n.language, n);
  useEffect(() => { if (docs.length) void g.estimate(docId, system, n * 120).then(setEst); }, [docId, n, docs.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = cards.filter((c) => c.due <= Date.now());

  async function generate() {
    const out = await g.run(docId, system, n * 120);
    if (out === null) return;
    const valid = validCards(parseJsonArray(out));
    if (!valid.length) { g.setErr(t("study.badJson")); return; }
    await db.flashcards.bulkPut(valid.map((c) => newCard({ courseId, ...c })));
  }

  function exportAnki() {
    const url = URL.createObjectURL(new Blob([ankiTsv(cards)], { type: "text/tab-separated-values;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "havruta-flashcards.txt" });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const [cram, setCram] = useState<FlashCard[] | null>(null);
  const [cramFilter, setCramFilter] = useState<CramFilter>("all");
  const [preview, setPreview] = useState<ImportedCard[] | null>(null);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function readImport(f: File | undefined) {
    if (!f) return;
    if (f.size > 5_000_000) { g.setErr(t("study.cards.importTooBig")); return; }
    const parsed = toCards(parseAnki(await f.text()));
    if (!parsed.length) { g.setErr(t("study.cards.importNone")); return; }
    g.setErr(""); setPreview(parsed);
  }
  async function confirmImport() {
    if (!preview) return;
    await db.flashcards.bulkPut(preview.map((c) => ({ ...newCard({ courseId, front: c.front, back: c.back, source: c.source }), tags: c.tags })));
    toast(t("study.cards.imported", { count: preview.length }));
    setPreview(null);
  }
  async function addOwn(e: FormEvent) {
    e.preventDefault();
    const made = toCards([{ front: front.trim(), back: back.trim() }]).filter((c) => c.front && c.back);
    if (!made.length) return;
    await db.flashcards.bulkPut(made.map((c) => newCard({ courseId, front: c.front, back: c.back })));
    toast(t("study.cards.added", { count: made.length }));
    setFront(""); setBack("");
  }
  const cramPool = cramQueue(cards, cramFilter);

  if (cram) return <CramCards queue={cram} onDone={() => setCram(null)} />;
  if (session?.length) return <StudyCards cards={session} onDone={() => setSession(null)} />;
  if (preview) return (
    <Card className="space-y-3">
      <h3 className="font-semibold"><AppIcon n="download" /> {t("study.cards.previewTitle", { count: preview.length })}</h3>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
        {preview.slice(0, 30).map((c, i) => (
          <li key={i} className="grid grid-cols-1 gap-2 p-2 text-sm sm:grid-cols-2"><Markdown text={c.front} /><div className="text-slate-600"><Markdown text={c.back} className="text-xs" />{c.tags?.length ? <div className="mt-1 text-[11px] text-slate-400"><AppIcon n="tag" /> {c.tags.join(", ")}</div> : null}</div></li>
        ))}
      </ul>
      {preview.length > 30 && <p className="text-xs text-slate-500">{t("study.cards.andMore", { count: preview.length - 30 })}</p>}
      <div className="flex gap-2"><Button onClick={() => void confirmImport()}><AppIcon n="check" /> {t("study.cards.importConfirm", { count: preview.length })}</Button><Button variant="subtle" onClick={() => setPreview(null)}>{t("common.cancel")}</Button></div>
    </Card>
  );
  return (
    <Card className="space-y-3">
      {docs.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <DocPicker docs={docs} value={docId} onChange={setDocId} />
          <label className="flex items-center gap-1 text-sm">{t("study.cards.count")}
            <Input type="number" min={4} max={40} value={n} onChange={(e) => setN(Math.max(4, Math.min(40, Number(e.target.value) || 12)))} className="w-20" />
          </label>
          <Button onClick={generate} disabled={g.busy}>{g.busy ? t("study.making") : <><AppIcon n="sparkles" /> {t("study.cards.make")}</>}{!g.busy && est && ` (${money(est.usd)})`}</Button>
        </div>
      ) : <p className="text-xs text-slate-500">{t("study.cards.aiNeedsFiles")}</p>}
      {docs.length > 0 && est?.truncated && <p className="text-xs text-amber-700">{t("study.truncated")}</p>}
      {g.err && <Alert tone="error">{g.err}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept=".txt,.tsv,.csv,text/plain,text/csv,text/tab-separated-values" className="hidden" onChange={(e) => { void readImport(e.target.files?.[0]); e.target.value = ""; }} />
        <Button variant="ghost" onClick={() => fileRef.current?.click()}><AppIcon n="download" /> {t("study.cards.import")}</Button>
        <span className="text-[11px] text-slate-500">{t("study.cards.importHint")}</span>
      </div>
      <details className="rounded-xl bg-slate-50 p-2 text-sm">
        <summary className="cursor-pointer font-medium"><AppIcon n="write" /> {t("study.cards.own")}</summary>
        <form onSubmit={(e) => void addOwn(e)} className="mt-2 space-y-2">
          <Textarea value={front} onChange={(e) => setFront(e.target.value)} rows={2} dir="auto" placeholder={t("study.cards.frontPh", { ex: i18n.language === "he" ? "{{c1::תשובה}}" : "{{c1::answer}}", interpolation: { escapeValue: false } })} aria-label={t("study.cards.front")} />
          <Textarea value={back} onChange={(e) => setBack(e.target.value)} rows={2} dir="auto" placeholder={t("study.cards.backPh")} aria-label={t("study.cards.back")} />
          <p className="text-[11px] text-slate-500">{t("study.cards.clozeHint", { ex1: "{{c1::…}}", ex2: "{{c1::…::hint}}", interpolation: { escapeValue: false } })}</p>
          <Button type="submit" disabled={!front.trim() || (!back.trim() && !/\{\{c\d+::/.test(front))}><AppIcon n="plus" /> {t("study.cards.add")}</Button>
        </form>
      </details>
      {cards.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={due.length ? "primary" : "subtle"} disabled={!due.length} onClick={() => setSession(due)}><AppIcon n="layers" /> {t("study.cards.study", { count: due.length })}</Button>
            <Button variant="ghost" onClick={exportAnki}><AppIcon n="download" /> {t("study.cards.anki")}</Button>
            {/* Only the card text travels: no review history, ease or due dates. */}
            <ShareButton variant="ghost" build={() => ({ v: 1, t: "deck", title: t("shareItem.deckTitle", { course: courseName }), course: courseName || undefined, cards: cards.slice(0, 500).map((c) => ({ f: c.front, b: c.back, src: c.source })) })} />
            <span className="text-xs text-slate-500">{t("study.cards.total", { count: cards.length })}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2 text-sm">
            <span className="font-medium"><AppIcon n="flame" /> {t("study.cards.cram")}</span>
            <select value={cramFilter} onChange={(e) => setCramFilter(e.target.value as CramFilter)} aria-label={t("study.cards.cramWhich")} className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs">
              {(["all", "marked", "hard"] as const).map((f) => <option key={f} value={f}>{t(`study.cards.cramFilter.${f}`)}</option>)}
            </select>
            <Button variant="subtle" disabled={!cramPool.length} onClick={() => setCram(cramPool)}>{t("study.cards.cramStart", { count: cramPool.length })}</Button>
            <span className="text-[11px] text-slate-500">{t("study.cards.cramHint")}</span>
          </div>
          <details>
            <summary className="cursor-pointer text-sm">{t("study.cards.all")}</summary>
            <ul className="mt-2 divide-y divide-slate-100">
              {cardPage.shown.map((c) => (
                <li key={c.id} className="flex items-start gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1"><Markdown text={c.front} /><div className="text-slate-500"><Markdown text={c.back} className="text-xs" /></div></div>
                  <button className={`text-sm ${c.marked ? "" : "opacity-30 grayscale"}`} onClick={() => void db.flashcards.update(c.id, { marked: !c.marked, updatedAt: Date.now() })} aria-pressed={!!c.marked} aria-label={t("study.cards.mark")} title={t("study.cards.mark")}><AppIcon n="star" /></button>
                  <button className="text-xs text-red-700 hover:underline" onClick={() => void db.flashcards.delete(c.id)} aria-label={t("study.materials.remove")}><AppIcon n="x" /></button>
                </li>
              ))}
            </ul>
            <ShowMore rest={cardPage.rest} onMore={cardPage.more} />
          </details>
        </>
      )}
    </Card>
  );
}

/** A card that turns over in 3D (a cross-fade-free instant swap with reduced motion). Only the visible face is read out. */
function FlipCard({ front, back, flipped, onFlip, label, tone = "slate" }: { front: React.ReactNode; back: React.ReactNode; flipped: boolean; onFlip: () => void; label: string; tone?: "slate" | "amber" }) {
  const face = `flex min-h-40 flex-col items-center justify-center rounded-2xl border bg-white p-5 text-center shadow-sm ${tone === "amber" ? "border-amber-200" : "border-slate-200"}`;
  const edge = { borderTop: "4px solid var(--course-accent, var(--color-slate-200))" }; // the course's color, set by the course page
  return (
    <div className={`flip ${flipped ? "on" : ""}`}>
      <div role="button" tabIndex={0} aria-label={label} aria-pressed={flipped} onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) onFlip(); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFlip(); } }} className="flip-in cursor-pointer rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
        <div className={face} style={edge} aria-hidden={flipped}>{front}</div>
        <div className={`${face} bg-brand-50/60`} style={edge} aria-hidden={!flipped}>{back}</div>
      </div>
    </div>
  );
}

function StudyCards({ cards, onDone }: { cards: FlashCard[]; onDone: () => void }) {
  const { t } = useTranslation();
  const cite = useCite(cards[0]?.courseId ?? "");
  const queue = useMemo(() => [...cards].sort((a, b) => a.due - b.due), [cards]);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const c = queue[i];
  async function grade(g: Grade) {
    await db.flashcards.put(review(c, g));
    setFlipped(false);
    if (i + 1 >= queue.length) { void import("./fx").then((m) => m.confetti({ count: 60 })); onDone(); } else setI(i + 1);
  }
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between text-sm text-slate-500">
        <span>{t("study.cards.progress", { i: i + 1, n: queue.length })}</span>
        <button className="hover:underline" onClick={onDone}>{t("study.cards.stop")}</button>
      </div>
      <FlipCard key={c.id} flipped={flipped} onFlip={() => setFlipped(!flipped)} label={t("study.cards.flip")}
        front={<><Markdown text={c.front} className="text-base" /><p className="mt-3 text-xs text-slate-400">{t("study.cards.tapToFlip")}</p></>}
        back={<><Markdown text={c.back} className="text-base" />{c.source && <p className="mt-2 text-xs text-slate-500"><SourceRef text={c.source} onOpen={cite.openRef} /></p>}</>} />
      {flipped && (
        <div className="grid grid-cols-4 gap-2">
          {(["again", "hard", "good", "easy"] as Grade[]).map((g) => (
            <Button key={g} variant={g === "good" ? "primary" : "subtle"} onClick={() => void grade(g)}>{t(`study.cards.grade.${g}`)}</Button>
          ))}
        </div>
      )}
      {cite.panel}
    </Card>
  );
}

/** "Exam tomorrow": go through cards until each is known once. The long-term schedule is not changed. */
function CramCards({ queue: start, onDone }: { queue: FlashCard[]; onDone: () => void }) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState(start);
  const [flipped, setFlipped] = useState(false);
  const [seen, setSeen] = useState(0);
  const c = queue[0];
  const finished = !c;
  // The whole cram deck is known: a short celebration (our own small confetti, skipped with reduced motion).
  useEffect(() => { if (finished) void import("./fx").then((m) => m.confetti({ count: 80 })); }, [finished]);
  if (!c) return (
    <Card className="space-y-3 text-center">
      <IconBadge n="party" tone="amber" size={56} />
      <p className="font-semibold">{t("study.cards.cramDone", { count: start.length, tries: t("study.cards.tries", { count: seen }) })}</p>
      <Button onClick={onDone}>{t("study.cards.back")}</Button>
    </Card>
  );
  const answer = (knew: boolean) => { setSeen((n) => n + 1); setFlipped(false); setQueue((q) => cramNext(q, knew)); };
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between text-sm text-slate-500">
        <span aria-live="polite"><AppIcon n="flame" /> {t("study.cards.cramLeft", { count: queue.length, total: start.length })}</span>
        <button className="hover:underline" onClick={onDone}>{t("study.cards.stop")}</button>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-amber-500 transition-all" style={{ width: `${((start.length - queue.length) / start.length) * 100}%` }} /></div>
      <FlipCard key={c.id} tone="amber" flipped={flipped} onFlip={() => setFlipped(!flipped)} label={t("study.cards.flip")}
        front={<><Markdown text={c.front} className="text-base" /><p className="mt-3 text-xs text-slate-400">{t("study.cards.tapToFlip")}</p></>}
        back={<Markdown text={c.back} className="text-base" />} />
      {flipped && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="subtle" onClick={() => answer(false)}><AppIcon n="refresh" /> {t("study.cards.cramAgain")}</Button>
          <Button onClick={() => answer(true)}><AppIcon n="check" /> {t("study.cards.cramKnew")}</Button>
        </div>
      )}
    </Card>
  );
}

interface QuizRun { questions: QuizQ[]; picks: (number | boolean | null)[]; checked: boolean }

function Quiz({ courseId, docs, courseName }: { courseId: string; docs: StudyDoc[]; courseName: string }) {
  const { t, i18n } = useTranslation();
  const cite = useCite(courseId);
  const [docId, setDocId] = useState("");
  const [n, setN] = useState(8);
  const [est, setEst] = useState<{ usd: number; truncated: boolean } | null>(null);
  const [run, setRun] = useState<QuizRun | null>(null);
  const [playing, setPlaying] = useState<SavedQuiz | null>(null);
  const [editing, setEditing] = useState<SavedQuiz | "new" | null>(null);
  const saved = useLiveQuery(() => listQuizzes(courseId), [courseId]) ?? [];
  const quizItem = (title: string, qs: QuizQ[]) => ({ v: 1 as const, t: "quiz" as const, title, course: courseName || undefined, qs: qs.slice(0, 30) });
  const start = (qz: SavedQuiz) => { setPlaying(qz); setRun({ questions: qz.qs, picks: qz.qs.map(() => null), checked: false }); };
  const [history, setHistory] = useState<{ at: number; score: number; total: number }[]>([]);
  const g = useGenerate(courseId);
  const system = studyPrompts.quiz(i18n.language, n);
  const key = `study.quiz.${courseId}`;
  useEffect(() => { void getKV(key, [] as typeof history).then(setHistory); }, [key]);
  useEffect(() => { void g.estimate(docId, system, n * 200).then(setEst); }, [docId, n, docs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function generate() {
    const out = await g.run(docId, system, n * 200);
    if (out === null) return;
    const qs = validQuiz(parseJsonArray(out));
    if (!qs.length) { g.setErr(t("study.badJson")); return; }
    setPlaying(null);
    setRun({ questions: qs, picks: qs.map(() => null), checked: false });
  }

  const score = run ? run.questions.reduce((s, q, i) => s + (q.options ? (run.picks[i] === q.answer ? 1 : 0) : run.picks[i] === true ? 1 : 0), 0) : 0;
  async function check() {
    if (!run) return;
    setRun({ ...run, checked: true });
    const next = [...history, { at: Date.now(), score, total: run.questions.length }].slice(-20);
    setHistory(next); await setKV(key, next);
  }
  function retryWrong() {
    if (!run) return;
    const wrong = run.questions.filter((q, i) => (q.options ? run.picks[i] !== q.answer : run.picks[i] !== true));
    setRun({ questions: wrong, picks: wrong.map(() => null), checked: false });
  }

  if (editing) return (
    <QuizEditor title={editing === "new" ? "" : editing.title} qs={editing === "new" ? undefined : editing.qs} onCancel={() => setEditing(null)}
      onSave={async (title, qs) => { await saveQuiz(courseId, { id: editing === "new" ? undefined : editing.id, title, qs }); toast(t("quizEdit.saved")); setEditing(null); }} />
  );

  return (
    <Card className="space-y-3">
      {saved.length > 0 && !run && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold"><AppIcon n="book" /> {t("quizSaved.title")}</h3>
          <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
            {saved.map((qz) => (
              <li key={qz.id} className="flex flex-wrap items-center gap-2 p-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium" dir="auto">{qz.title}</span>
                <span className="text-xs text-slate-500">{t("quizSaved.count", { n: qz.qs.length })}</span>
                <Button variant="subtle" className="!py-1" onClick={() => start(qz)}><AppIcon n="play" /> {t("quizSaved.play")}</Button>
                <ShareButton variant="ghost" build={() => quizItem(qz.title, qz.qs)} />
                <button type="button" className="min-h-9 px-1 text-xs text-brand-700 hover:underline" onClick={() => setEditing(qz)}><AppIcon n="pencil" /> {t("quizSaved.edit")}</button>
                <button type="button" className="min-h-9 px-1 text-xs text-red-700 hover:underline" aria-label={t("quizSaved.delete")} onClick={() => { if (confirm(t("quizSaved.deleteConfirm"))) void deleteQuiz(courseId, qz.id); }}><AppIcon n="x" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!run && <Button variant="subtle" onClick={() => setEditing("new")}><AppIcon n="write" /> {t("quizSaved.new")}</Button>}
      {docs.length > 0 ? <div className="flex flex-wrap items-center gap-2">
        <DocPicker docs={docs} value={docId} onChange={setDocId} />
        <label className="flex items-center gap-1 text-sm">{t("study.quiz.count")}
          <Input type="number" min={3} max={20} value={n} onChange={(e) => setN(Math.max(3, Math.min(20, Number(e.target.value) || 8)))} className="w-20" />
        </label>
        <Button onClick={generate} disabled={g.busy}>{g.busy ? t("study.making") : <><AppIcon n="sparkles" /> {t("study.quiz.make")}</>}{!g.busy && est && ` (${money(est.usd)})`}</Button>
      </div> : <p className="text-xs text-slate-500">{t("quizSaved.aiNeedsFiles")}</p>}
      {playing && run && <p className="text-sm font-semibold" dir="auto"><AppIcon n="clipboard" /> {playing.title}</p>}
      {est?.truncated && <p className="text-xs text-amber-700">{t("study.truncated")}</p>}
      {g.err && <Alert tone="error">{g.err}</Alert>}
      {history.length > 0 && !run && <p className="text-xs text-slate-500">{t("study.quiz.last", { score: history[history.length - 1].score, total: history[history.length - 1].total })}</p>}
      {run && (
        <div className="space-y-4">
          {run.questions.map((q, i) => (
            <fieldset key={i} className="space-y-2 rounded-xl border border-slate-200 p-3">
              <legend className="px-1 text-xs text-slate-500">{t("study.quiz.q", { n: i + 1 })}</legend>
              <Markdown text={q.q} />
              {q.options ? q.options.map((o, k) => {
                const picked = run.picks[i] === k, right = run.checked && k === q.answer, wrong = run.checked && picked && k !== q.answer;
                return (
                  <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm ${right ? "border-emerald-400 bg-emerald-50" : wrong ? "border-red-300 bg-red-50" : picked ? "border-brand-400" : "border-slate-200"}`}>
                    <input type="radio" name={`q${i}`} disabled={run.checked} checked={picked} onChange={() => setRun({ ...run, picks: run.picks.map((p, j) => (j === i ? k : p)) })} />
                    <Markdown text={o} />
                  </label>
                );
              }) : run.checked && (
                <div className="space-y-2 text-sm">
                  <div className="rounded-lg bg-slate-50 p-2"><Markdown text={String(q.answer)} /></div>
                  <div className="flex gap-2">
                    <Button variant={run.picks[i] === true ? "primary" : "subtle"} onClick={() => setRun({ ...run, picks: run.picks.map((p, j) => (j === i ? true : p)) })}><AppIcon n="check" /> {t("study.quiz.gotIt")}</Button>
                    <Button variant={run.picks[i] === false ? "primary" : "subtle"} onClick={() => setRun({ ...run, picks: run.picks.map((p, j) => (j === i ? false : p)) })}><AppIcon n="x" /> {t("study.quiz.missedIt")}</Button>
                  </div>
                </div>
              )}
              {!q.options && !run.checked && <p className="text-xs text-slate-500">{t("study.quiz.openHint")}</p>}
              {run.checked && (q.explain || q.source) && (
                <div className="text-xs text-slate-600">{q.explain && <Markdown text={q.explain} className="text-xs" />}{q.source && <p className="mt-1 text-slate-500"><SourceRef text={q.source} onOpen={cite.openRef} /></p>}</div>
              )}
            </fieldset>
          ))}
          {!run.checked ? <Button onClick={check}>{t("study.quiz.check")}</Button> : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{t("study.quiz.score", { score, total: run.questions.length })}</span>
              {score < run.questions.length && <Button variant="subtle" onClick={retryWrong}><AppIcon n="refresh" /> {t("study.quiz.retryWrong")}</Button>}
              {!playing && <Button variant="subtle" onClick={async () => { const qz = await saveQuiz(courseId, { title: t("quizSaved.defaultTitle", { course: courseName, date: new Date().toLocaleDateString(i18n.language) }), qs: run.questions }); setPlaying(qz); toast(t("quizEdit.saved")); }}><AppIcon n="save" /> {t("quizSaved.save")}</Button>}
              <ShareButton variant="ghost" build={() => quizItem(playing?.title ?? t("quizSaved.defaultTitle", { course: courseName, date: new Date().toLocaleDateString(i18n.language) }), run.questions)} />
              <Button variant="ghost" onClick={() => { setRun(null); setPlaying(null); }}>{t("study.quiz.close")}</Button>
            </div>
          )}
        </div>
      )}
      {cite.panel}
    </Card>
  );
}
