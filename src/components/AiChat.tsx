import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LlmError, estimateChatCost, getLlmSettings, prompts, streamChat, type ChatAttachment, type ChatTurn } from "../llm/client";
import { saveToCloud } from "../cloud";
import { createPost } from "../social/nostr";
import { getKV, setKV } from "../db/db";
import { Markdown } from "./Markdown";
import { Alert, Button, errMsg } from "./ui";
import { toast } from "./fx";
import { AppIcon, IconBadge } from "./ui/AppIcons";

export interface AiPreset {
  id: string;
  icon: string;
  label: string;
  /** Sent as the message. With `draft`, put in the box for the user to finish instead. */
  prompt: string;
  draft?: boolean;
}

export interface FileSource { name: string; mime?: string; load: () => Promise<Blob> }

interface Stored { turns: (ChatTurn & { at: number })[] }

const MAX_FILE = 20 * 1024 * 1024;
const MAX_STORED = 40;

async function toAttachment(name: string, blob: Blob): Promise<ChatAttachment> {
  if (blob.size > MAX_FILE) throw new Error("TOO_BIG");
  const mime = blob.type || (name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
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
 * An AI conversation about one thing (a course, an assignment, a group, a study session).
 * Quick-start buttons, follow-up questions, files, a cost estimate before sending, and actions on each answer.
 */
export function AiChat({ scope, about, who = "student", context, contextLabel, presets, courseHash, groupId, shareTitle, files = [], onInsert, insertLabel, compact }: {
  scope: string;
  about: string;
  who?: "student" | "staff";
  context: string;
  contextLabel?: string;
  presets: AiPreset[];
  courseHash?: string;
  groupId?: string;
  shareTitle: string;
  files?: FileSource[];
  onInsert?: (text: string) => void;
  insertLabel?: string;
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const key = `ai.chat.${scope}`;
  const [turns, setTurns] = useState<Stored["turns"]>([]);
  const [draft, setDraft] = useState("");
  const [attach, setAttach] = useState<ChatAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [err, setErr] = useState("");
  const [cost, setCost] = useState<{ usd: number; known: boolean } | null>(null);
  const [spent, setSpent] = useState(0);
  const [hasKey, setHasKey] = useState(true);
  const [showFiles, setShowFiles] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Attachments are kept for this visit only: large files are not stored on the device.
  const liveFiles = useRef(new Map<number, ChatAttachment[]>());
  const system = prompts.system(i18n.language, who, about);

  useEffect(() => { void getKV<Stored>(key, { turns: [] }).then((s) => setTurns(s.turns)); }, [key]);
  useEffect(() => {
    void (async () => {
      const { vault } = await import("../crypto/vault");
      const s = await getLlmSettings();
      setHasKey(!!(await vault.get(`llm:${s.provider}`)));
    })();
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [turns.length, streaming]);

  // Estimate what the next message would cost.
  useEffect(() => {
    const id = setTimeout(() => {
      const next: ChatTurn[] = [...apiTurns(turns), { role: "user", text: draft || "…", attachments: attach }];
      void estimateChatCost({ system, context, turns: next }).then(setCost);
    }, 250);
    return () => clearTimeout(id);
  }, [draft, attach, turns, context, system]); // eslint-disable-line react-hooks/exhaustive-deps

  function apiTurns(list: Stored["turns"]): ChatTurn[] {
    return list.map((x, i) => ({ role: x.role, text: x.text, attachments: liveFiles.current.get(i) }));
  }

  async function persist(list: Stored["turns"]) {
    // Keep the text of the conversation; file contents stay in memory only.
    await setKV(key, { turns: list.slice(-MAX_STORED).map((x) => ({ ...x, attachments: x.attachments?.map((a) => ({ name: a.name, mime: a.mime, size: a.size })) })) });
  }

  async function send(text: string) {
    const msg = text.trim();
    if (!msg || busy) return;
    setErr(""); setDraft(""); setShowFiles(false);
    const userTurn = { role: "user" as const, text: msg, attachments: attach.length ? attach : undefined, at: Date.now() };
    const list = [...turns, userTurn];
    if (attach.length) liveFiles.current.set(list.length - 1, attach);
    setAttach([]);
    setTurns(list);
    setBusy(true); setStreaming("");
    abort.current = new AbortController();
    let out = "";
    try {
      const u = await streamChat({ system, context, turns: apiTurns(list), onText: (d) => { out += d; setStreaming(out); }, signal: abort.current.signal });
      setSpent((s) => s + u.costUsd);
    } catch (e) {
      if (e instanceof LlmError) setErr(e.code === "NO_KEY" ? t("ai.noKey") : e.code === "BUDGET" ? t("ai.budget") : e.code === "REFUSAL" ? t("ai.refusal") : e.code === "FILE_UNSUPPORTED" ? t("chat.fileUnsupported") : e.message);
      else if ((e as Error)?.name !== "AbortError") setErr(errMsg(e));
    } finally {
      const done = out ? [...list, { role: "assistant" as const, text: out, at: Date.now() }] : list;
      setTurns(done);
      setStreaming("");
      setBusy(false);
      await persist(done);
    }
  }

  async function addFile(name: string, blob: Blob) {
    try { const a = await toAttachment(name, blob); setAttach((x) => [...x.filter((y) => y.name !== a.name), a]); }
    catch (e) { setErr(errMsg(e) === "TOO_BIG" ? t("chat.tooBig") : errMsg(e) === "UNSUPPORTED_TYPE" ? t("chat.badType") : errMsg(e)); }
  }

  async function reset() {
    abort.current?.abort();
    liveFiles.current.clear();
    setTurns([]); setErr(""); setSpent(0);
    await setKV(key, { turns: [] });
  }

  const last = turns.length - 1;
  const showPresets = !turns.length && !busy;

  return (
    <div className={`flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 ${compact ? "" : "min-h-[420px]"}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 text-xs text-slate-600">
        <span className="font-semibold text-slate-800"><AppIcon n="sparkles" /> {t("chat.title")}</span>
        {contextLabel && <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-slate-200" title={t("chat.contextHint")}><AppIcon n="book" /> {contextLabel}</span>}
        {turns.length > 0 && <button type="button" onClick={() => void reset()} className="ms-auto rounded-lg px-2 py-1 hover:bg-white"><AppIcon n="eraser" /> {t("chat.new")}</button>}
      </div>

      {!hasKey && <div className="p-3"><Alert tone="warn">{t("ai.noKey")} <a href="#/settings" className="font-medium underline">{t("chat.toSettings")}</a></Alert></div>}

      <div className={`flex-1 space-y-3 overflow-y-auto p-3 ${compact ? "max-h-[50vh]" : "max-h-[62vh]"}`} aria-live="polite">
        {showPresets && (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">{t("chat.start")}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {presets.map((p) => (
                <button key={p.id} type="button" disabled={!hasKey}
                  onClick={() => (p.draft ? (setDraft(p.prompt), setTimeout(() => inputRef.current?.focus(), 0)) : void send(p.prompt))}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-start text-sm shadow-sm transition hover:border-brand-500 hover:shadow disabled:opacity-50">
                  <IconBadge n={p.icon} tone="violet" /><span className="font-medium">{p.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
            {m.role === "user" ? (
              <div className="max-w-[88%] rounded-2xl rounded-ss-sm bg-brand-700 px-3.5 py-2 text-sm text-white shadow-sm" dir="auto">
                {m.attachments?.length ? <div className="mb-1 flex flex-wrap gap-1">{m.attachments.map((a) => <span key={a.name} className="rounded-full bg-white/20 px-2 py-0.5 text-[11px]"><AppIcon n="clip" /> {a.name}</span>)}</div> : null}
                <p className="whitespace-pre-wrap">{m.text}</p>
              </div>
            ) : (
              <div className="w-full max-w-[94%] rounded-2xl rounded-se-sm bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
                <Markdown text={m.text} />
                <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-100 pt-2 text-xs">
                  <Act onClick={() => { void navigator.clipboard.writeText(m.text); toast(t("chat.copied")); }}><AppIcon n="copy" /> {t("chat.copy")}</Act>
                  <Act onClick={async () => {
                    try { const where = await saveToCloud(`${shareTitle} ${new Date(m.at).toISOString().slice(0, 10)}`, m.text); toast(t("cloud.savedTo", { name: where })); }
                    catch (e) { setErr(errMsg(e) === "NO_CLOUD" ? t("cloud.noCloud") : errMsg(e)); }
                  }}><AppIcon n="cloud" /> {t("cloud.save")}</Act>
                  {courseHash && <Act onClick={async () => {
                    if (!confirm(groupId ? t("chat.shareGroupConfirm") : t("chat.shareConfirm"))) return;
                    await createPost({ courseHash, groupId, kind: "summary", title: shareTitle, body: m.text, tags: [], authorName: (await getKV<string>("settings.displayName", "")) || undefined });
                    toast(t("chat.shared"));
                  }}><AppIcon n="megaphone" /> {groupId ? t("chat.shareGroup") : t("ai.share")}</Act>}
                  {onInsert && <Act onClick={() => { onInsert(m.text); toast(t("chat.inserted")); }}><AppIcon n="clipboard" /> {insertLabel}</Act>}
                </div>
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex justify-end">
            <div className="w-full max-w-[94%] rounded-2xl rounded-se-sm bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
              {streaming ? <Markdown text={streaming} /> : <span className="inline-flex gap-1 text-slate-400" aria-label={t("chat.thinking")}><Dot d="0s" /><Dot d=".15s" /><Dot d=".3s" /></span>}
            </div>
          </div>
        )}
        {!busy && turns.length > 0 && turns[last].role === "assistant" && (
          <div className="flex flex-wrap gap-1.5">
            {presets.filter((p) => !p.draft).slice(0, 4).map((p) => (
              <button key={p.id} type="button" onClick={() => void send(p.prompt)} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs transition hover:border-brand-500"><AppIcon n={p.icon} /> {p.label}</button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {err && <div className="px-3"><Alert tone="error">{err}</Alert></div>}

      <form className="space-y-1.5 border-t border-slate-200 bg-white p-2.5 sm:rounded-b-2xl" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        {attach.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {attach.map((a) => (
              <span key={a.name} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs"><AppIcon n="clip" /> <bdi className="max-w-48 truncate">{a.name}</bdi>
                <button type="button" aria-label={t("chat.removeFile", { name: a.name })} onClick={() => setAttach((x) => x.filter((y) => y !== a))} className="text-slate-500 hover:text-red-600"><AppIcon n="x" /></button>
              </span>
            ))}
          </div>
        )}
        {showFiles && (
          <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-xl border border-slate-200 p-1.5">
            <button type="button" onClick={() => fileRef.current?.click()} className="block w-full rounded-lg px-2 py-1.5 text-start text-sm hover:bg-slate-50"><AppIcon n="monitor" /> {t("chat.fromDevice")}</button>
            {files.map((f) => (
              <button key={f.name} type="button" className="block w-full truncate rounded-lg px-2 py-1.5 text-start text-sm hover:bg-slate-50" onClick={async () => {
                setShowFiles(false);
                try { await addFile(f.name, await f.load()); } catch (e) { setErr(t("chat.loadFailed", { msg: errMsg(e) })); }
              }}><AppIcon n="file" /> <bdi>{f.name}</bdi></button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <button type="button" onClick={() => (files.length ? setShowFiles((x) => !x) : fileRef.current?.click())} className="shrink-0 rounded-lg p-2 text-lg hover:bg-slate-100" title={t("chat.attach")} aria-label={t("chat.attach")}><AppIcon n="clip" /></button>
          <textarea ref={inputRef} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={!hasKey}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }}
            placeholder={turns.length ? t("chat.followUp") : t("chat.placeholder")} dir="auto"
            className="max-h-40 min-h-[40px] flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none [field-sizing:content]" />
          {busy
            ? <Button type="button" variant="subtle" onClick={() => abort.current?.abort()}><AppIcon n="stop" /> {t("ai.stop")}</Button>
            : <Button type="submit" disabled={!draft.trim() || !hasKey}>{t("chat.send")}</Button>}
        </div>
        <input ref={fileRef} type="file" className="hidden" accept=".pdf,image/*,.txt,.md,.py,.c,.h,.cpp,.java,.js,.ts,.json,.csv,.tex,.m,.r,.sql"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addFile(f.name, f); }} />
        <p className="px-1 text-[11px] text-slate-500">
          {cost?.known ? t("chat.estimate", { cost: cost.usd < 0.01 ? "<0.01" : cost.usd.toFixed(2) }) : t("chat.estimateUnknown")}
          {spent > 0 && ` · ${t("chat.spent", { cost: spent < 0.01 ? "<0.01" : spent.toFixed(2) })}`}
          {" · "}{t("chat.enterHint")}
        </p>
      </form>
    </div>
  );
}

function Act({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="rounded-lg px-2 py-1 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900">{children}</button>;
}
const Dot = ({ d }: { d: string }) => <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: d }} />;
