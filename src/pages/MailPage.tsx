/** Outlook mail inside Havruta: folders, list, reading, compose, reply, forward, flag, archive and delete. */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Textarea } from "../components/ui";
import { toast } from "../components/fx";
import {
  folders as loadFolders, forward, mailAccount, mailAvailable, mailSignIn, message, messages, move, parseRecipients, reply, send, setFlag, setRead,
  MailNotConfigured, type Folder, type Msg, type MsgHead,
} from "../mail/outlook";

type Compose = { mode: "new" | "reply" | "replyAll" | "forward"; to: string; cc: string; subject: string; body: string; ref?: Msg };

const when = (t: number, lang: string) => {
  const d = new Date(t), today = new Date();
  return new Intl.DateTimeFormat(lang, d.toDateString() === today.toDateString() ? { timeStyle: "short" } : { day: "numeric", month: "short" }).format(d);
};

export function MailPage() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<"loading" | "off" | "signedOut" | "ready">("loading");
  const [account, setAccount] = useState("");
  const [fs, setFs] = useState<Folder[]>([]);
  const [folder, setFolder] = useState("");
  const [list, setList] = useState<MsgHead[]>([]);
  const [next, setNext] = useState<string | undefined>();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [compose, setCompose] = useState<Compose | null>(null);

  const fail = useCallback((e: unknown) => {
    if (e instanceof MailNotConfigured) { setState("off"); return; }
    const m = (e as Error).message ?? "";
    setErr(m.startsWith("BAD_ADDRESS:") ? t("mail.badAddress", { a: m.slice(12) }) : m.includes("401") || m.includes("403") ? t("mail.denied") : t("mail.failed"));
  }, [t]);

  useEffect(() => { void (async () => {
    if (!(await mailAvailable())) { setState("off"); return; }
    const a = await mailAccount();
    if (!a) { setState("signedOut"); return; }
    setAccount(a); setState("ready");
  })(); }, []);

  const refreshFolders = useCallback(async () => {
    try { const f = await loadFolders(); setFs(f); setFolder((cur) => cur || f.find((x) => x.well === "inbox")?.id || f[0]?.id || ""); } catch (e) { fail(e); }
  }, [fail]);
  useEffect(() => { if (state === "ready") void refreshFolders(); }, [state, refreshFolders]);

  const loadList = useCallback(async (more = false) => {
    if (!folder) return;
    setBusy(true); setErr("");
    try {
      const r = await messages(folder, { search: q.trim() || undefined, next: more ? next : undefined });
      setList((l) => (more ? [...l, ...r.items] : r.items)); setNext(r.next);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }, [folder, q, next, fail]);
  useEffect(() => { void loadList(); setOpen(null); }, [folder]); // eslint-disable-line react-hooks/exhaustive-deps

  async function read(h: MsgHead) {
    try { setOpen(await message(h.id)); setList((l) => l.map((x) => (x.id === h.id ? { ...x, read: true } : x))); void refreshFolders(); } catch (e) { fail(e); }
  }
  async function act(fn: () => Promise<unknown>, done: string, close = false) {
    try { await fn(); toast(done); if (close) setOpen(null); await loadList(); void refreshFolders(); } catch (e) { fail(e); }
  }
  const wellId = (w: string) => fs.find((f) => f.well === w)?.id ?? w;

  async function submit() {
    if (!compose) return;
    setBusy(true); setErr("");
    try {
      if (compose.mode === "reply" || compose.mode === "replyAll") await reply(compose.ref!.id, compose.body, compose.mode === "replyAll");
      else if (compose.mode === "forward") await forward(compose.ref!.id, parseRecipients(compose.to), compose.body);
      else {
        const to = parseRecipients(compose.to);
        if (!to.length) throw new Error("BAD_ADDRESS:—");
        await send({ to, cc: parseRecipients(compose.cc), subject: compose.subject.trim(), body: compose.body });
      }
      toast(t("mail.sent")); setCompose(null); void refreshFolders();
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  if (state === "loading") return <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />;
  if (state === "off") return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-bold text-slate-900">📧 {t("mail.title")}</h1>
      <Alert tone="info">{t("mail.off")}</Alert>
      <p className="text-sm text-slate-600">{t("mail.offMeanwhile")}</p>
    </div>
  );
  if (state === "signedOut") return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-bold text-slate-900">📧 {t("mail.title")}</h1>
      <p className="text-slate-700">{t("mail.intro")}</p>
      <p className="text-sm text-slate-500">🔒 {t("mail.privacy")}</p>
      {err && <Alert tone="error">{err}</Alert>}
      <Button onClick={async () => { try { setAccount(await mailSignIn()); setState("ready"); } catch (e) { fail(e); } }}>{t("mail.signIn")}</Button>
      <p className="text-xs text-slate-500">{t("mail.orgNote")}</p>
    </div>
  );

  const cur = fs.find((f) => f.id === folder);
  const outgoing = cur?.well === "sentitems" || cur?.well === "drafts";
  const name = (f: Folder) => (f.well ? t(`mail.well.${f.well}`) : f.name);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold text-slate-900">📧 {t("mail.title")}</h1>
        <span className="text-sm text-slate-500">{account}</span>
        <Button className="ms-auto" onClick={() => setCompose({ mode: "new", to: "", cc: "", subject: "", body: "" })}>✏️ {t("mail.compose")}</Button>
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      <div className="grid gap-3 lg:grid-cols-[12rem_20rem_1fr]">
        <nav aria-label={t("mail.folders")} className="lg:space-y-1">
          <select className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm lg:hidden" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label={t("mail.folders")}>
            {fs.map((f) => <option key={f.id} value={f.id}>{name(f)}{f.unread ? ` (${f.unread})` : ""}</option>)}
          </select>
          <ul className="hidden space-y-1 lg:block">
            {fs.map((f) => (
              <li key={f.id}><button onClick={() => setFolder(f.id)} aria-current={f.id === folder ? "true" : undefined}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-start text-sm ${f.id === folder ? "bg-brand-50 font-semibold text-brand-700" : "hover:bg-slate-50"}`}>
                <span className="truncate">{name(f)}</span>{f.unread > 0 && <span className="text-xs">{f.unread}</span>}
              </button></li>
            ))}
          </ul>
        </nav>
        <section className={`space-y-2 ${open ? "hidden lg:block" : ""}`} aria-label={cur ? name(cur) : t("mail.list")}>
          <form onSubmit={(e) => { e.preventDefault(); void loadList(); }}><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`🔎 ${t("mail.search")}`} aria-label={t("mail.search")} /></form>
          {!list.length && !busy && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{t("mail.empty")}</p>}
          <ul className="space-y-1">
            {list.map((m) => (
              <li key={m.id}><button onClick={() => void read(m)} aria-current={open?.id === m.id ? "true" : undefined}
                className={`w-full rounded-xl px-3 py-2 text-start ring-1 ${open?.id === m.id ? "bg-brand-50 ring-brand-600" : "bg-white ring-slate-200 hover:bg-slate-50"}`}>
                <div className="flex items-center gap-2 text-sm">
                  {!m.read && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label={t("mail.unread")} />}
                  <span className={`truncate ${m.read ? "" : "font-semibold"}`}>{outgoing && m.to?.length ? `${t("mail.to")}: ${m.to.map((x) => x.name || x.address).join(", ")}` : m.from.name || m.from.address}</span>
                  <span className="ms-auto shrink-0 text-xs text-slate-500">{m.flagged ? "🚩 " : ""}{m.attachments ? "📎 " : ""}{when(m.date, i18n.language)}</span>
                </div>
                <div className={`truncate text-sm ${m.read ? "text-slate-700" : "font-semibold text-slate-900"}`} dir="auto">{m.subject || t("mail.noSubject")}</div>
                <div className="truncate text-xs text-slate-500" dir="auto">{m.preview}</div>
              </button></li>
            ))}
          </ul>
          {next && <Button variant="subtle" className="w-full" disabled={busy} onClick={() => void loadList(true)}>{t("mail.more")}</Button>}
        </section>
        <article className={`min-w-0 rounded-2xl bg-white p-4 ring-1 ring-slate-200 ${open ? "" : "hidden lg:block"}`}>
          {!open ? <p className="text-center text-sm text-slate-500">{t("mail.pick")}</p> : (
            <div className="space-y-3">
              <button className="text-sm text-brand-700 lg:hidden" onClick={() => setOpen(null)}>← {t("mail.back")}</button>
              <h2 className="text-lg font-semibold" dir="auto">{open.subject || t("mail.noSubject")}</h2>
              <div className="text-sm text-slate-600">
                <div><b>{open.from.name}</b> &lt;{open.from.address}&gt; · {new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(open.date)}</div>
                <div className="text-xs">{t("mail.to")}: {open.to.map((a) => a.name || a.address).join(", ")}{open.cc.length ? ` · ${t("mail.cc")}: ${open.cc.map((a) => a.name || a.address).join(", ")}` : ""}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="subtle" onClick={() => setCompose({ mode: "reply", to: open.from.address, cc: "", subject: `RE: ${open.subject}`, body: "", ref: open })}>↩ {t("mail.reply")}</Button>
                <Button variant="subtle" onClick={() => setCompose({ mode: "replyAll", to: "", cc: "", subject: `RE: ${open.subject}`, body: "", ref: open })}>↩↩ {t("mail.replyAll")}</Button>
                <Button variant="subtle" onClick={() => setCompose({ mode: "forward", to: "", cc: "", subject: `FW: ${open.subject}`, body: "", ref: open })}>↪ {t("mail.forward")}</Button>
                <Button variant="subtle" onClick={() => void act(() => setFlag(open.id, !open.flagged).then(() => setOpen({ ...open, flagged: !open.flagged })), open.flagged ? t("mail.unflagged") : t("mail.flagged"))}>🚩 {open.flagged ? t("mail.unflag") : t("mail.flag")}</Button>
                <Button variant="subtle" onClick={() => void act(() => setRead(open.id, false), t("mail.markedUnread"), true)}>✉️ {t("mail.markUnread")}</Button>
                {cur?.well !== "archive" && <Button variant="subtle" onClick={() => void act(() => move(open.id, wellId("archive")), t("mail.archived"), true)}>🗄 {t("mail.archive")}</Button>}
                {cur?.well !== "deleteditems" && <Button variant="subtle" onClick={() => void act(() => move(open.id, wellId("deleteditems")), t("mail.deleted"), true)}>🗑 {t("mail.delete")}</Button>}
                {open.webLink && <a className="self-center text-sm text-brand-700" href={open.webLink} target="_blank" rel="noreferrer">{t("mail.openOutlook")} ↗</a>}
              </div>
              {open.attachments && <p className="text-xs text-slate-500">📎 {t("mail.attachmentsHint")}</p>}
              <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800" dir="auto">{open.body}</div>
            </div>
          )}
        </article>
      </div>

      {compose && (
        <div role="dialog" aria-modal="true" aria-label={t(`mail.mode.${compose.mode}`)} className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={() => setCompose(null)}>
          <form className="max-h-[85vh] w-full max-w-xl space-y-2 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <h2 className="text-lg font-semibold">{t(`mail.mode.${compose.mode}`)}</h2>
            {(compose.mode === "reply" || compose.mode === "replyAll") ? <p className="text-sm text-slate-600">{t("mail.replyTo", { name: compose.ref!.from.name || compose.ref!.from.address })}</p> : (
              <>
                <Input required value={compose.to} onChange={(e) => setCompose({ ...compose, to: e.target.value })} placeholder={t("mail.toPh")} aria-label={t("mail.to")} dir="ltr" />
                {compose.mode === "new" && <Input value={compose.cc} onChange={(e) => setCompose({ ...compose, cc: e.target.value })} placeholder={t("mail.ccPh")} aria-label={t("mail.cc")} dir="ltr" />}
              </>
            )}
            {compose.mode === "new" && <Input required value={compose.subject} onChange={(e) => setCompose({ ...compose, subject: e.target.value })} placeholder={t("mail.subject")} aria-label={t("mail.subject")} />}
            <Textarea rows={8} value={compose.body} onChange={(e) => setCompose({ ...compose, body: e.target.value })} placeholder={t("mail.bodyPh")} aria-label={t("mail.body")} dir="auto" />
            {compose.mode !== "new" && <p className="text-xs text-slate-500">{t("mail.quoteNote")}</p>}
            {err && <Alert tone="error">{err}</Alert>}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>{busy ? "…" : `📤 ${t("mail.send")}`}</Button>
              <Button type="button" variant="subtle" onClick={() => setCompose(null)}>{t("common.cancel")}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
