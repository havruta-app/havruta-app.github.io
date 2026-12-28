import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { estimateChatCost, getLlmSettings, prompts, streamChat, type ChatAttachment, type ChatTurn } from "../llm/client";
import { llmErrorText } from "../llm/errorText";
import { saveToCloud } from "../cloud";
import { createPost } from "../social/nostr";
import { db, getKV } from "../db/db";
import { isDemo } from "../demo/mode";
import { CITE_RULES, buildRequest, findLocal, courseSources, coursesFor, dropCites, requestSize, type Jump, type Labels, type Passage, type Source } from "../chat/sources";
import { clearChats, deleteChat, listChats, renameChat, saveChat, titleOf, type Conversation, type StoredTurn } from "../chat/history";
import { noteTitle, saveNote, toMarkdown, type Make } from "../chat/actions";
import { HistoryList, MakeDialog, LocalSearch, SourceBar } from "../chat/ui";
import { PREFS_KEY, type CoursePrefs } from "../courses/prefs";
import { newDraft, type PersonalDraft } from "../planner/personal";
import { CiteContext, CiteNames, Markdown } from "./Markdown";
import { MoreMenu } from "./MoreMenu";
import { Alert, Button, errMsg } from "./ui";
import { toast } from "./fx";
import DuoMoodAvatar from "./ui/DuoMoodAvatar";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const HandOff = lazy(() => import("../chat/HandOff"));
const CitationPanel = lazy(() => import("./CitationPanel").then((m) => ({ default: m.CitationPanel })));
const PersonalItemDialog = lazy(() => import("./PersonalItemDialog"));

export interface AiPreset {
  id: string;
  icon: string;
  label: string;
  /** Sent as the message. With `draft`, put in the box for the user to finish instead. */
  prompt: string;
  draft?: boolean;
}

export interface FileSource { name: string; mime?: string; load: () => Promise<Blob> }

const MAX_FILE = 20 * 1024 * 1024;

async function toAttachment(name: string, blob: Blob): Promise<ChatAttachment> {
  if (blob.size > MAX_FILE) throw new Error("TOO_BIG");
  const mime = blob.type || (name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
  // A notebook's cells, without its outputs: pictures inside them are huge and mean nothing as text.
  if (/\.ipynb$/i.test(name)) { const { textPages } = await import("../study/extract"); return { name, mime: "text/plain", size: blob.size, text: textPages(await blob.text(), name).map((p) => p.text).join("\n") }; }
  const textLike = /^text\/|json|xml|javascript|x-python|x-c|x-java/.test(mime) || /\.(txt|md|py|c|h|cpp|java|js|ts|json|csv|tex|m|r|sql|html|css)$/i.test(name);
  if (textLike) return { name, mime: "text/plain", size: blob.size, text: await blob.text() };
  if (mime === "application/pdf" || /^image\/(png|jpeg|gif|webp)$/.test(mime)) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { name, mime, size: blob.size, data: btoa(bin) };
  }
  throw new Error("UNSUPPORTED_TYPE");
}

/**
 * An AI conversation about one thing (a course, an assignment, a group, a study session, or the app as a whole).
 * It answers from the sources the student picked, points to the exact page, note or message, and every answer can
 * become a note, flashcards, a quiz or a task. Earlier conversations stay on the device. Without a key or a
 * connection it still searches the material and shows the closest passages.
 */
const clip = (s: string) => (s.length > 220 ? `${s.slice(0, 220).trimEnd()}…` : s);
export function AiChat({ scope, about, who = "student", courseId, everything, context, contextLabel, extra, presets, courseHash, groupId, shareTitle, files = [], onInsert, insertLabel, compact, fill, seed, onJump }: {
  scope: string;
  about: string;
  who?: "student" | "staff";
  /** Brings the course's files, notes, messages and deadlines as sources. */
  courseId?: string;
  /** Every visible course, for questions that are not about one course. */
  everything?: boolean;
  /** Text of this place alone (a group's posts, an assignment's instructions). */
  context?: string;
  contextLabel?: string;
  extra?: Source[];
  presets: AiPreset[];
  courseHash?: string;
  groupId?: string;
  shareTitle: string;
  files?: FileSource[];
  onInsert?: (text: string) => void;
  insertLabel?: string;
  compact?: boolean;
  /** Fills its container (the side panel) instead of having its own height. */
  fill?: boolean;
  seed?: string;
  /** Called before a citation opens another screen. */
  onJump?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language, demo = isDemo();
  const [chats, setChats] = useState<Conversation[]>([]);
  const [chatId, setChatId] = useState<string>(() => crypto.randomUUID());
  const [turns, setTurns] = useState<StoredTurn[]>([]);
  const draftKey = `havruta.chat.draft.${scope}`;
  const [draft, setDraftState] = useState(() => seed ?? sessionStorage.getItem(draftKey) ?? "");
  const setDraft = (v: string) => { setDraftState(v); try { if (v) sessionStorage.setItem(draftKey, v); else sessionStorage.removeItem(draftKey); } catch { /* storage full: the draft stays on screen */ } };
  const [editing, setEditing] = useState<number | null>(null);
  const [attach, setAttach] = useState<ChatAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [err, setErr] = useState("");
  const [cost, setCost] = useState<{ input: number; usd: number; known: boolean } | null>(null);
  const [spent, setSpent] = useState(0);
  const [hasKey, setHasKey] = useState(true);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [showFiles, setShowFiles] = useState(false);
  const [hand, setHand] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [page, setPage] = useState<Extract<Jump, { to: "page" }> | null>(null);
  const [making, setMaking] = useState<{ kind: Make; text: string; title: string } | null>(null);
  const [task, setTask] = useState<PersonalDraft | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Conversations deleted during this visit: an answer still on its way must not bring them back. */
  const gone = useRef(new Set<string>());
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Attachments are kept for this visit only: large files are not stored on the device.
  const liveFiles = useRef(new Map<number, ChatAttachment[]>());
  const canAsk = demo || (hasKey && online);

  /* ---------- sources ---------- */
  const L: Labels = useMemo(() => ({ page: t("study.page", { n: "{{n}}" }), ...(t("chat.src", { returnObjects: true }) as Omit<Labels, "page">) }), [t]);
  const found = useLiveQuery(async () => {
    if (!courseId && !everything) return [];
    const ids = courseId ? [courseId] : coursesFor("", await db.courses.toArray(), await getKV<CoursePrefs>(PREFS_KEY, {}));
    return courseSources(ids, { lang, L, staff: who === "staff", many: !courseId, shared: !!groupId });
  }, [courseId, everything, lang, L, who, groupId]);
  // What the student switched, for this visit. Grades start off every time.
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const sources: Source[] = useMemo(() => [
    ...(context?.trim() ? [{ id: "extra", kind: "extra" as const, label: contextLabel ?? about, text: context, size: context.length }] : []),
    ...(extra ?? []), ...(found ?? []),
  ].map((s) => ({ ...s, off: flipped[s.id] ?? s.off })), [context, contextLabel, about, extra, found, flipped]);
  const ready = useRef({ sources, loaded: false });
  ready.current = { sources, loaded: found !== undefined };
  const known = new Set((found ?? []).filter((s) => s.kind === "file").map((s) => s.id.split(/:(?:moodle|upload):/)[1]));
  const unread = courseId ? files.filter((f) => READABLE.test(f.name) && !known.has(f.name)) : [];
  const system = `${prompts.system(lang, who, about)} ${CITE_RULES}\nToday is ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.`;

  useEffect(() => { let live = true; void listChats(scope).then((l) => { if (!live) return; setChats(l); if (l[0] && !seed) { setChatId(l[0].id); setTurns(l[0].turns); } }); return () => { live = false; }; }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    void (async () => {
      const { vault } = await import("../crypto/vault");
      const s = await getLlmSettings();
      setHasKey(!!(await vault.get(`llm:${s.provider}`).catch(() => null)));
    })();
    const net = () => setOnline(navigator.onLine);
    addEventListener("online", net); addEventListener("offline", net);
    return () => { removeEventListener("online", net); removeEventListener("offline", net); };
  }, []);
  // Follow the answer while the reader is at the bottom; someone who scrolled up to read is left alone.
  const stick = useRef(true);
  useEffect(() => { stick.current = true; }, [turns.length, showHistory]);
  useEffect(() => { const el = scroller.current; if (el && stick.current && turns.length) el.scrollTop = el.scrollHeight; }, [turns.length, streaming, showHistory]);
  useEffect(() => { if (seed) inputRef.current?.focus(); }, [seed]);

  const fixedText = sources.filter((s) => !s.off && s.text).map((s) => s.text).join("\n\n");
  const extraTokens = Math.round((requestSize(sources) - fixedText.length) / 2);
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      void estimateChatCost({ system, context: fixedText, turns: [...apiTurns(turns), { role: "user", text: draft || "…", attachments: attach }] }, 1500, Math.max(0, extraTokens)).then((c) => { if (live) setCost(c); });
    }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [draft, attach, turns, fixedText, extraTokens]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Earlier turns as the provider gets them: text only, without source numbers that belonged to another question. */
  function apiTurns(list: StoredTurn[]): ChatTurn[] {
    const out: ChatTurn[] = [];
    list.forEach((x, i) => {
      if (x.local) { out.pop(); return; } // found on the device: the AI never saw it
      out.push({ role: x.role, text: x.role === "assistant" ? dropCites(x.text, x.cites?.length ?? 0) : x.text, attachments: liveFiles.current.get(i) });
    });
    return out;
  }

  async function persist(id: string, list: StoredTurn[]) {
    await saveChat(scope, { id, title: titleOf(list), at: Date.now(), turns: list });
    setChats(await listChats(scope));
  }

  async function send(text: string, from: StoredTurn[] = editing === null ? turns : turns.slice(0, editing), again?: StoredTurn) {
    const msg = text.trim();
    if (!msg || busy) return;
    for (const k of [...liveFiles.current.keys()]) if (k >= from.length && !(again && k === from.length)) liveFiles.current.delete(k);
    const sent = again ? liveFiles.current.get(from.length) : attach.length ? attach : undefined;
    const list: StoredTurn[] = [...from, { role: "user", text: msg, attachments: sent, at: Date.now() }];
    if (sent) liveFiles.current.set(list.length - 1, sent);
    const id = chatId;
    setErr(""); setShowFiles(false); setEditing(null); setTurns(list); setBusy(true); setStreaming("");
    if (!again) { setDraft(""); setAttach([]); }
    const ac = (abort.current = new AbortController());
    let out = "", cites: Passage[] = [], local = false, failed = false;
    try {
      // A question sent the moment the page opened waits for the material, instead of going out without it.
      for (let i = 0; i < 80 && !ready.current.loaded && !ac.signal.aborted; i++) await new Promise((r) => setTimeout(r, 100));
      const sources = ready.current.sources;
      let use = sources;
      if (everything) { // a hidden course joins only when the question names it
        const ids = coursesFor(msg, await db.courses.toArray(), await getKV<CoursePrefs>(PREFS_KEY, {})).filter((x) => !sources.some((s) => s.courseId === x));
        if (ids.length) use = [...sources, ...await courseSources(ids, { lang, L, staff: who === "staff", many: true })];
      }
      const prev = from.slice(-2).map((x) => (x.role === "assistant" ? dropCites(x.text).slice(-300) : x.text.slice(0, 400))).join("\n");
      if (!canAsk) {
        local = true;
        cites = await findLocal(use, msg);
        out = cites.length ? `${t("chat.localFound")}\n\n${cites.map((c, i) => `- ${clip(c.text.replace(/\s+/g, " ").replace(/[`#*|>]/g, "").replace(/^\s*-\s+/, "").trim())} [${i + 1}]`).join("\n")}` : t("chat.localNone");
      } else {
        const req = await buildRequest(use, msg, prev), api = apiTurns(list);
        cites = req.cites;
        api[api.length - 1] = { ...api[api.length - 1], text: `${req.block}${msg}` };
        const u = await streamChat({ system, context: req.context || undefined, turns: api, onText: (d) => { out += d; if (!ac.signal.aborted) setStreaming(out); }, signal: ac.signal });
        if (!ac.signal.aborted) setSpent((s) => s + u.costUsd);
      }
    } catch (e) {
      failed = !ac.signal.aborted;
      if (failed) setErr(llmErrorText(e, t));
    }
    const done: StoredTurn[] = out ? [...list, { role: "assistant", text: out, at: Date.now(), cites: cites.map(({ label, go }) => ({ label, go })), ...(local ? { local } : {}), ...(ac.signal.aborted || failed ? { stopped: true } : {}) }] : list;
    if (gone.current.has(id)) return; // deleted while it was being written
    await persist(id, done).catch(() => setErr(t("chat.saveFailed")));
    if (abort.current !== ac) return; // another conversation was opened meanwhile
    setTurns(done); setStreaming(""); setBusy(false);
  }
  /** Files are not stored: after a reload the question comes back to the box, to attach them again. */
  function lostFiles(at: number) {
    if (!turns[at].attachments?.length || liveFiles.current.has(at)) return false;
    setEditing(at); setDraft(turns[at].text); setAttach([]); setErr(t("chat.reattach", { names: turns[at].attachments!.map((a) => a.name).join(", ") }));
    return true;
  }
  /** Asks the last question again (after an error, or for another answer). */
  function retry() {
    const at = turns.map((x) => x.role).lastIndexOf("user");
    if (at >= 0 && lostFiles(at)) return;
    if (at >= 0) void send(turns[at].text, turns.slice(0, at), turns[at]);
  }

  async function addFile(name: string, blob: Blob) {
    setErr("");
    try { const a = await toAttachment(name, blob); setAttach((x) => [...x.filter((y) => y.name !== a.name), a]); }
    catch (e) { setErr(errMsg(e) === "TOO_BIG" ? t("chat.tooBig") : errMsg(e) === "UNSUPPORTED_TYPE" ? t("chat.badType") : errMsg(e)); }
  }
  /** Reads a course file into the on-device index, so answers can quote its pages. */
  async function read(f: FileSource) {
    setErr("");
    try { const { addDocument } = await import("../study"); await addDocument(courseId!, await f.load(), f.name, "moodle"); }
    catch (e) { setErr(/TOO_BIG|UNSUPPORTED/.test(errMsg(e)) ? t("chat.badType") : t("chat.loadFailed", { msg: errMsg(e) })); }
  }

  /** Leaves this conversation: whatever is still streaming is stopped, and its text so far is kept in the history. */
  function openChat(c: Conversation | null) {
    if (c && c.id === chatId) { setShowHistory(false); return; }
    const ac = abort.current; abort.current = null; ac?.abort();
    liveFiles.current.clear();
    setChatId(c?.id ?? crypto.randomUUID()); setTurns(c?.turns ?? []); setErr(""); setSpent(0); setBusy(false); setStreaming(""); setEditing(null); setShowHistory(false);
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  }

  function jump(go?: Jump) {
    if (!go) return;
    if (go.to === "page") { setPage(go); return; }
    onJump?.();
    if (go.to === "hash") location.hash = go.hash;
    else void import("../help/Assistant").then(async (m) => { const { KB } = await import("../help/kb"); const a = KB.find((x) => x.id === go.id); if (a) m.goTo(a); });
  }

  const last = turns.length - 1;
  const showPresets = !turns.length && !busy;
  const question = (i: number) => turns.slice(0, i).reverse().find((x) => x.role === "user")?.text ?? about;
  const md = (m: StoredTurn) => toMarkdown(m.text, m.cites, t("chat.sources"));
  const headBtn = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2 hover:bg-white";

  const more = (m: StoredTurn, i: number) => [
    ...(courseId ? [
      { icon: "printer" as const, label: t("chat.toSheet"), onClick: () => void saveNote(courseId, noteTitle(m.text, question(i)), md(m), true).then(() => toast(t("chat.sheetSaved"))) },
      { icon: "target" as const, label: t("chat.toQuiz"), onClick: () => setMaking({ kind: "quiz", text: m.text, title: noteTitle(m.text, question(i)) }) },
    ] : []),
    { icon: "calendar" as const, label: t("chat.toTask"), onClick: () => setTask({ ...newDraft(new Date(Date.now() + 86_400_000)), title: noteTitle(m.text, question(i)), courseId: courseId ?? "" }) },
    { icon: "cloud" as const, label: t("cloud.save"), onClick: () => void (async () => {
      try { const where = await saveToCloud(`${shareTitle} ${new Date(m.at).toISOString().slice(0, 10)}`, md(m)); toast(t("cloud.savedTo", { name: where })); }
      catch (e) { setErr(errMsg(e) === "NO_CLOUD" ? t("cloud.noCloud") : errMsg(e)); }
    })() },
    ...(courseHash ? [{ icon: "megaphone" as const, label: groupId ? t("chat.shareGroup") : t("ai.share"), onClick: () => void (async () => {
      if (!confirm(groupId ? t("chat.shareGroupConfirm") : t("chat.shareConfirm"))) return;
      try {
        await createPost({ courseHash, groupId, kind: "summary", title: shareTitle, body: dropCites(m.text, m.cites?.length ?? 0), tags: [], authorName: (await getKV<string>("settings.displayName", "")) || undefined });
        toast(t("chat.shared"));
      } catch (e) { setErr(errMsg(e)); }
    })() }] : []),
  ];

  const front = !hasKey && !demo && showPresets; // no key and nothing asked yet: the search is the screen
  const answer = (m: StoredTurn, i: number) => (
    <div className="w-full min-w-0 rounded-2xl rounded-se-sm bg-white px-3.5 py-3 shadow-sm ring-1 ring-slate-200 sm:max-w-[94%] sm:px-4" data-answer>
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500"><DuoMoodAvatar size={24} /> {m.local ? t("chat.localBadge") : t("chat.aiName")}</p>
      <CiteNames.Provider value={(n) => m.cites?.[n - 1]?.label}>
        <CiteContext.Provider value={(n) => jump(m.cites?.[n - 1]?.go)}><Markdown text={m.text} /></CiteContext.Provider>
      </CiteNames.Provider>
      {m.stopped && <p className="mt-2 text-xs text-slate-500">{t("chat.stopped")}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2 text-xs">
        <Act icon="copy" label={t("chat.copy")} onClick={() => void navigator.clipboard.writeText(md(m)).then(() => toast(t("chat.copied")), () => toast(t("chat.copyFailed")))} />
        {courseId && <Act icon="notebook" label={t("chat.toNote")} onClick={() => void saveNote(courseId, noteTitle(m.text, question(i)), md(m)).then((id) => toast(t("chat.noteSaved"), 5000, { label: t("chat.openNote"), run: () => jump({ to: "hash", hash: `#/notebooks/${encodeURIComponent(courseId)}/${encodeURIComponent(id)}` }) }))} />}
        {courseId && !m.local && <Act icon="layers" label={t("chat.toCards")} onClick={() => setMaking({ kind: "cards", text: m.text, title: noteTitle(m.text, question(i)) })} />}
        {onInsert && <Act icon="clipboard" label={insertLabel ?? ""} onClick={() => { onInsert(dropCites(m.text, m.cites?.length ?? 0)); toast(t("chat.inserted")); }} />}
        {i === last && !busy && <Act icon="refresh" label={t("chat.again")} onClick={retry} />}
        <MoreMenu small items={more(m, i)} />
      </div>
    </div>
  );

  return (
    <div data-chat className={`flex min-w-0 flex-col bg-slate-50/70 ${fill ? "h-full" : `rounded-2xl border border-slate-200 ${compact ? "" : "min-h-[420px]"}`}`}>
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 py-1.5 text-xs text-slate-600">
        <span className="min-w-0 flex-1 truncate font-semibold text-slate-800"><AppIcon n="sparkles" /> {showHistory ? t("chat.history") : (turns.length > 0 && chats.find((c) => c.id === chatId)?.title) || t("chat.title")}</span>
        {chats.length > 0 && <button type="button" aria-pressed={showHistory} onClick={() => setShowHistory((x) => !x)} className={headBtn}><AppIcon n={showHistory ? "chat" : "history"} /> {t(showHistory ? "chat.backToChat" : "chat.history")}</button>}
        {turns.length > 0 && !showHistory && <button type="button" onClick={() => openChat(null)} className={headBtn}><AppIcon n="plus" /> {t("chat.new")}</button>}
      </div>

      <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
        className={`relative min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain ${showHistory ? "" : "p-3"} ${fill ? "" : compact ? "max-h-[50dvh]" : "max-h-[60dvh]"}`}>
        {showHistory ? (
          <HistoryList list={chats} current={chatId} onOpen={openChat}
            onRename={(id, title) => void renameChat(scope, id, title).then(() => listChats(scope)).then(setChats)}
            onDelete={(c) => { const cur = c.id === chatId; if (cur) { gone.current.add(c.id); openChat(null); setShowHistory(true); } void deleteChat(scope, c.id).then(() => listChats(scope)).then((l) => { setChats(l); toast(t("chat.deleted"), 6000, { label: t("dnd.undo"), run: () => { gone.current.delete(c.id); void saveChat(scope, c).then(() => listChats(scope)).then(setChats); } }); }); }}
            onClear={() => { gone.current.add(chatId); openChat(null); void clearChats(scope).then(() => setChats([])); }} />
        ) : <>
          {front && <LocalSearch value={draft} onChange={setDraft} onSearch={() => void send(draft)} many={!courseId} sources={sources} unread={unread} onRead={courseId ? read : undefined} onLeave={onJump} />}
          {showPresets && canAsk && (
            <div className="space-y-2">
              <div className="flex items-center gap-3 py-1"><DuoMoodAvatar size={64} /><p className="min-w-0 flex-1 text-sm text-slate-700">{t("chat.start")}</p></div>
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(13rem,100%),1fr))" }}>
                {presets.map((p) => (
                  <button key={p.id} type="button"
                    onClick={() => (p.draft ? (setDraft(p.prompt), setTimeout(() => inputRef.current?.focus(), 0)) : void send(p.prompt))}
                    className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 text-start text-sm transition hover:border-brand-400">
                    <IconBadge n={p.icon} tone="violet" /><span className="font-medium">{p.label}</span>
                  </button>
                ))}
              </div>
              <details className="text-sm" onToggle={(e) => { if (e.currentTarget.open) setHand(true); }}>
                <summary className="inline-flex min-h-9 cursor-pointer items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"><AppIcon n="copy" /> {t("chat.hand.other")}</summary>
                {hand && <Suspense fallback={null}><HandOff sources={sources} topic={draft} /></Suspense>}
              </details>
            </div>
          )}
          {turns.map((m, i) => (
            <div key={`${m.at}-${i}`} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
              {m.role === "user" ? (
                <div className="group/me flex max-w-[95%] items-end gap-1">
                  <div className="min-w-0 rounded-2xl rounded-ss-sm bg-brand-700 px-3.5 py-2 text-sm text-white shadow-sm" dir="auto">
                    {m.attachments?.length ? <div className="mb-1 flex flex-wrap gap-1">{m.attachments.map((a) => <span key={a.name} className="max-w-full truncate rounded-full bg-white/20 px-2 py-0.5 text-[11px]"><AppIcon n="clip" /> {a.name}</span>)}</div> : null}
                    <p className="whitespace-pre-wrap break-words">{m.text}</p>
                  </div>
                  {!busy && i === turns.map((x) => x.role).lastIndexOf("user") && <button type="button" aria-label={t("chat.edit")} title={t("chat.edit")} className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"
                    onClick={() => { if (lostFiles(i)) return; setEditing(i); setDraft(m.text); setAttach(liveFiles.current.get(i) ?? []); setTimeout(() => inputRef.current?.focus(), 0); }}><AppIcon n="pencil" /></button>}
                </div>
              ) : answer(m, i)}
            </div>
          ))}
          {busy && (
            <div className="flex justify-end">
              <div className="w-full min-w-0 rounded-2xl rounded-se-sm bg-white px-3.5 py-3 shadow-sm ring-1 ring-slate-200 sm:max-w-[94%] sm:px-4">
                <DuoMoodAvatar mood="thinking" size={32} className="mb-1.5" />
                {streaming ? <div data-writing><Markdown text={dropCites(streaming)} /></div> : <span className="inline-flex gap-1 text-slate-400"><Dot d="0s" /><Dot d=".15s" /><Dot d=".3s" /></span>}
              </div>
            </div>
          )}
        </>}
      </div>
      {/* Read out once per answer, not on every streamed word. */}
      <p role="status" className="sr-only">{busy ? t("chat.thinking") : turns[last]?.role === "assistant" ? t("chat.ready") : ""}</p>

      {err && <div className="flex items-start gap-2 px-3 pb-2"><DuoMoodAvatar mood="oops" /><div className="min-w-0 flex-1"><Alert tone="error">{err}{turns[last] && !busy && <button type="button" onClick={retry} className="ms-2 font-semibold underline">{t("chat.retry")}</button>}</Alert></div></div>}

      {!showHistory && <form className={`space-y-1 border-t border-slate-200 bg-white p-2.5 ${fill ? "" : "rounded-b-2xl"}`} style={fill ? { paddingBottom: "max(.625rem, env(safe-area-inset-bottom))" } : undefined} onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <SourceBar sources={sources} unread={unread} onRead={courseId ? read : undefined} hint={t(who === "staff" ? "chat.sourcesHintStaff" : "chat.sourcesHint")}
          onToggle={(id) => setFlipped((f) => ({ ...f, [id]: !sources.find((s) => s.id === id)?.off }))}
          onAll={(on) => setFlipped(Object.fromEntries(sources.map((s) => [s.id, on ? !!s.personal : true])))} />
        {!online && !demo && <p role="status" className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900"><AppIcon n="alert" /> {t("chat.offline")}</p>}
        {editing !== null && <p className="flex items-center gap-2 px-1 text-xs text-slate-600"><AppIcon n="pencil" /> {t("chat.editing")} <button type="button" onClick={() => { setEditing(null); setDraft(""); setAttach([]); }} className="act">{t("common.cancel")}</button></p>}
        {attach.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {attach.map((a) => (
              <span key={a.name} className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs"><AppIcon n="clip" /> <bdi className="max-w-48 truncate">{a.name}</bdi>
                <button type="button" aria-label={t("chat.removeFile", { name: a.name })} onClick={() => setAttach((x) => x.filter((y) => y !== a))} className="text-slate-500 hover:text-red-700"><AppIcon n="x" /></button>
              </span>
            ))}
          </div>
        )}
        {showFiles && (
          <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-xl border border-slate-200 p-1.5">
            <button type="button" onClick={() => fileRef.current?.click()} className="block min-h-10 w-full rounded-lg px-2 text-start text-sm hover:bg-slate-50"><AppIcon n="monitor" /> {t("chat.fromDevice")}</button>
            {files.map((f) => (
              <button key={f.name} type="button" className="block min-h-10 w-full truncate rounded-lg px-2 text-start text-sm hover:bg-slate-50" onClick={async () => {
                setShowFiles(false);
                try { await addFile(f.name, await f.load()); } catch (e) { setErr(t("chat.loadFailed", { msg: errMsg(e) })); }
              }}><AppIcon n="file" /> <bdi>{f.name}</bdi></button>
            ))}
          </div>
        )}
        {!front && <div className="flex items-end gap-1.5">
          <button type="button" onClick={() => (files.length ? setShowFiles((x) => !x) : fileRef.current?.click())} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-lg text-slate-600 hover:bg-slate-100" title={t("chat.attach")} aria-label={t("chat.attach")}><AppIcon n="clip" /></button>
          <textarea ref={inputRef} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t("chat.placeholder")} enterKeyHint="send"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }}
            placeholder={turns.length ? t("chat.followUp") : t(canAsk ? "chat.placeholder" : "chat.localPlaceholder")} dir="auto"
            className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-brand-600 focus:outline-none [field-sizing:content]" />
          {busy
            ? <Button type="button" variant="subtle" className="min-h-11 shrink-0" onClick={() => abort.current?.abort()}><AppIcon n="stop" /> {t("ai.stop")}</Button>
            : <Button type="submit" className="min-h-11 shrink-0" disabled={!draft.trim()}>{t(canAsk ? "chat.send" : "chat.localSend")}</Button>}
        </div>}
        <input ref={fileRef} type="file" className="hidden" accept=".pdf,image/*,.txt,.md,.py,.c,.h,.cpp,.java,.js,.ts,.json,.csv,.tex,.m,.r,.sql,.ipynb"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addFile(f.name, f); }} />
        {canAsk && <p className="px-1 text-[11px] tabular-nums text-slate-500">
          {demo ? t("chat.demoCost") : <>{cost && t("chat.tokens", { n: Math.max(100, Math.round(cost.input / 100) * 100).toLocaleString(lang) })}{" · "}{cost?.known ? t("chat.estimate", { cost: cost.usd < 0.01 ? "<0.01" : cost.usd.toFixed(2) }) : t("chat.estimateUnknown")}
          {spent > 0 && ` · ${t("chat.spent", { cost: spent < 0.01 ? "<0.01" : spent.toFixed(2) })}`}</>}
          <span className="hidden sm:inline">{" · "}{t("chat.enterHint")}</span>
        </p>}
      </form>}

      {page && <Suspense fallback={null}><CitationPanel target={page} onClose={() => setPage(null)} /></Suspense>}
      {making && <MakeDialog kind={making.kind} text={making.text} title={making.title} courseId={courseId} onClose={() => setMaking(null)} />}
      {task && <Suspense fallback={null}><PersonalItemDialog draft={task} onClose={() => setTask(null)} /></Suspense>}
    </div>
  );
}

const READABLE = /\.(pdf|pptx|docx|txt|md|py|c|h|cpp|java|js|ts|json|csv|tex|m|r|sql|ipynb)$/i;
function Act({ onClick, icon, label }: { onClick: () => void; icon: import("./ui/AppIcons").IconName; label: string }) {
  return <button type="button" onClick={onClick} className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"><AppIcon n={icon} /> {label}</button>;
}
const Dot = ({ d }: { d: string }) => <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: d }} />;
