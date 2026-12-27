/** Outlook mail inside Havruta: folders, list, reading, compose, reply, forward, flag, archive and delete. */
import { cloudErrorKind } from "../cloud/errors";
import { usePane } from "../workspace/pane";
import { useFocusTrap } from "../components/useFocusTrap";
import type { MailAcc } from "../mail/outlook";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Select, Alert, Button, Input, Textarea, PageTitle } from "../components/ui";
import { toast } from "../components/fx";
import {
  folders as loadFolders, forward, mailAccount, mailAccounts, mailAvailable, mailSignIn, mailSignOut, mailUse, message, messages, move, parseRecipients, reply, send, setFlag, setRead,
  MailNotConfigured, type Folder, type Msg, type MsgHead,
} from "../mail/outlook";
import { courseOf } from "../mail/match";
import { MAIL_COURSE, rememberCourseMail, setMailCourse, useCourseSigs } from "../mail/courseMail";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV } from "../db/db";
import { AppIcon } from "../components/ui/AppIcons";

type Compose = { mode: "new" | "reply" | "replyAll" | "forward"; to: string; cc: string; subject: string; body: string; ref?: Msg };

const when = (t: number, lang: string) => {
  const d = new Date(t), today = new Date();
  return new Intl.DateTimeFormat(lang, d.toDateString() === today.toDateString() ? { timeStyle: "short" } : { day: "numeric", month: "short" }).format(d);
};

export function MailPage() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<"loading" | "off" | "signedOut" | "ready">("loading");
  const [account, setAccount] = useState("");
  const [accs, setAccs] = useState<MailAcc[]>([]);
  const [orgBlocked, setOrgBlocked] = useState(false);
  const fsRef = useRef<Folder[]>([]);
  const [gen, setGen] = useState(0);
  useEffect(() => { if (state === "ready") void mailAccounts().then(setAccs); }, [state, account]);
  /** After switching or signing out: drop what was loaded for the previous mailbox. */
  const switched = (a: string | null) => {
    setFs([]); setFolder(""); setList([]); setNext(undefined); setOpen(null); setErr("");
    if (a) { setAccount(a); setGen((g) => g + 1); } else { setAccount(""); setState("signedOut"); }
  };
  const [fs, setFs] = useState<Folder[]>([]);
  const [folder, setFolder] = useState("");
  const [list, setList] = useState<MsgHead[]>([]);
  const [next, setNext] = useState<string | undefined>();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [compose, setCompose] = useState<Compose | null>(null);
  const composeBox = useRef<HTMLDivElement>(null);
  const closeCompose = useCallback(() => setCompose(null), []);
  useFocusTrap(composeBox, !!compose, closeCompose);
  const pane = usePane();
  const params = new URLSearchParams(pane.hash().split("?")[1] ?? "");
  const [course, setCourse] = useState(params.get("course") ?? "");
  const sigs = useCourseSigs();
  const byHand = useLiveQuery(() => getKV<Record<string, string>>(MAIL_COURSE, {}), []);
  const ofMail = useCallback((m: MsgHead) => (byHand && m.id in byHand ? byHand[m.id] || null : courseOf(m, sigs)), [byHand, sigs]);
  const tagOf = useMemo(() => new Map(list.map((m) => [m.id, ofMail(m)])), [list, ofMail]);
  const nameOf = (id: string) => { const c = sigs.find((x) => x.id === id); return c ? c.alias || c.name : ""; };
  const shown = course === "" ? list : list.filter((m) => (course === "*" ? !!tagOf.get(m.id) : tagOf.get(m.id) === course));
  const courseMailCount = list.filter((m) => tagOf.get(m.id)).length;

  // Course emails feed the calendar suggestions (dates, rooms, office hours).
  useEffect(() => {
    const items = list.flatMap((m) => { const c = tagOf.get(m.id); return c ? [{ id: `mail:${m.id}`, courseId: c, subject: m.subject, text: m.preview, created: Math.floor(m.date / 1000) }] : []; });
    void rememberCourseMail(items);
  }, [list, tagOf]);

  const fail = useCallback((e: unknown) => {
    if (e instanceof MailNotConfigured) { setState("off"); return; }
    const m = (e as Error).message ?? "";
    const kind = cloudErrorKind(e);
    if (kind === "orgBlocked" || /consent|approval/i.test(m)) { setOrgBlocked(true); setErr(t("mail.orgBlocked")); return; }
    // Microsoft's "Need admin approval" page has no way back but closing the window, so show the other way here too.
    if (kind === "cancelled") { setOrgBlocked(true); setErr(t("mail.closed")); return; }
    const code = m.match(/Graph (-?\d+)/)?.[1];
    setErr(m.startsWith("BAD_ADDRESS:") ? t("mail.badAddress", { a: m.slice(12) }) : m.includes("401") || m.includes("403") ? t("mail.denied") : code === "429" ? t("mail.busy") : t("mail.failed") + (code && code !== "-1" ? ` (${code})` : ""));
  }, [t]);

  useEffect(() => { void (async () => {
    if (!(await mailAvailable())) { setState("off"); return; }
    const a = await mailAccount();
    if (!a) { setState("signedOut"); return; }
    setAccount(a); setState("ready"); localStorage.setItem("havruta.mail.used", "1");
  })(); }, []);

  const refreshFolders = useCallback(async () => {
    try { const f = await loadFolders(); setFs(f); setFolder((cur) => cur || f.find((x) => x.well === "inbox")?.id || f[0]?.id || ""); }
    catch (e) { if (!fsRef.current.length) fail(e); } // a missed count refresh is not worth an error
  }, [fail]);
  useEffect(() => { if (state === "ready") void refreshFolders(); }, [state, refreshFolders, gen]);
  useEffect(() => { fsRef.current = fs; }, [fs]);

  const loadList = useCallback(async (more = false) => {
    if (!folder) return;
    setBusy(true); setErr("");
    try {
      const r = await messages(folder, { search: q.trim() || undefined, next: more ? next : undefined });
      setList((l) => (more ? [...l, ...r.items] : r.items)); setNext(r.next);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }, [folder, q, next, fail]);
  useEffect(() => { void loadList(); setOpen(null); }, [folder]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = params.get("m"); if (state === "ready" && id) void message(id).then(setOpen).catch(() => {}); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  async function read(h: MsgHead) {
    try {
      const full = await message(h.id);
      setOpen(full);
      const c = ofMail(full);
      if (c) void rememberCourseMail([{ id: `mail:${full.id}`, courseId: c, subject: full.subject, text: full.body.slice(0, 4000), created: Math.floor(full.date / 1000) }]); setList((l) => l.map((x) => (x.id === h.id ? { ...x, read: true } : x))); void refreshFolders(); } catch (e) { fail(e); }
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
      <PageTitle n="mail" tone="sky">{t("mail.title")}</PageTitle>
      <Alert tone="info">{t("mail.off")}</Alert>
      <p className="text-sm text-slate-600">{t("mail.offMeanwhile")}</p>
    </div>
  );
  if (state === "signedOut") return (
    <div data-tour="mail" className="mx-auto max-w-2xl space-y-3">
      <PageTitle n="mail" tone="sky">{t("mail.title")}</PageTitle>
      <p className="text-slate-700">{t("mail.intro")}</p>
      <p className="text-sm text-slate-500"><AppIcon n="lock" /> {t("mail.privacy")}</p>
      {err && <Alert tone="error">{err}</Alert>}
      <Button onClick={async () => { try { setAccount(await mailSignIn()); setState("ready"); } catch (e) { fail(e); } }}>{t("mail.signIn")}</Button>
      <p className="text-xs text-slate-500">{t("mail.orgNote")}</p>
      <UniForward open={orgBlocked} />
    </div>
  );

  const cur = fs.find((f) => f.id === folder);
  const outgoing = cur?.well === "sentitems" || cur?.well === "drafts";
  const name = (f: Folder) => (f.well ? t(`mail.well.${f.well}`) : f.name);
  return (
    <div className="space-y-3">
      <div data-tour="mail-tools" className="flex flex-wrap items-center gap-2">
        <PageTitle n="mail" tone="sky">{t("mail.title")}</PageTitle>
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100" aria-label={t("mail.accountMenu")}><AppIcon n="user" /> {account} <AppIcon n="chevron" /></summary>
          <div className="fixed inset-x-4 z-20 mt-1 sm:absolute sm:inset-x-auto sm:start-0 sm:w-72 space-y-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
            {accs.map((x) => (
              <button key={x.id} type="button" className={`block w-full truncate rounded-lg px-2 py-1.5 text-start text-sm hover:bg-slate-100 ${x.label === account ? "font-semibold text-brand-700" : "text-slate-700"}`}
                onClick={async (e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; if (x.label !== account) switched(await mailUse(x.id)); }}>
                {x.label === account ? <><AppIcon n="check" />{" "}</> : ""}{x.label}
              </button>
            ))}
            <hr className="border-slate-200" />
            <button type="button" className="block w-full rounded-lg px-2 py-1.5 text-start text-sm text-slate-700 hover:bg-slate-100"
              onClick={async (e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; try { switched(await mailSignIn()); } catch (er) { fail(er); } }}><AppIcon n="plus" /> {t("mail.addAccount")}</button>
            <button type="button" className="block w-full rounded-lg px-2 py-1.5 text-start text-sm text-red-700 hover:bg-red-50"
              onClick={async (e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; if (!confirm(t("mail.signOutConfirm", { a: account }))) return; await mailSignOut(); switched(await mailAccount()); }}><AppIcon n="logout" /> {t("mail.signOut")}</button>
          </div>
        </details>
        <select value={course} onChange={(e) => setCourse(e.target.value)} aria-label={t("mail.byCourse")} className="ms-auto max-w-[14rem] rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm">
          <option value="">{t("mail.allMail")}</option>
          <option value="*">{t("mail.courseMail")}</option>
          {sigs.map((c) => <option key={c.id} value={c.id}>{c.alias || c.name}</option>)}
        </select>
        {courseMailCount > 0 && <a href="#/calendar?suggest=1" className="act"><AppIcon n="bulb" /> {t("mail.toCalendar")}</a>}
        <Button onClick={() => setCompose({ mode: "new", to: "", cc: "", subject: "", body: "" })}><AppIcon n="pencil" /> {t("mail.compose")}</Button>
      </div>
      {err && (
        <Alert tone="error">
          <span className="flex flex-wrap items-center gap-2">{err}
            <button type="button" className="font-semibold underline" onClick={() => { setErr(""); if (!fs.length) void refreshFolders(); else void loadList(); }}><AppIcon n="refresh" /> {t("mail.retry")}</button>
          </span>
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[12rem_20rem_minmax(0,1fr)]">
        <nav aria-label={t("mail.folders")} className="min-w-0 lg:space-y-1">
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
        <section data-tour="mail" className={`min-w-0 space-y-2 ${open ? "hidden lg:block" : ""}`} aria-label={cur ? name(cur) : t("mail.list")}>
          <form onSubmit={(e) => { e.preventDefault(); void loadList(); }}><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("mail.search")} aria-label={t("mail.search")} /></form>
          {course && <p className="text-xs text-slate-500">{t("mail.filterNote", { n: shown.length, total: list.length })}</p>}
          {!shown.length && !busy && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{t("mail.empty")}</p>}
          <ul className="space-y-1">
            {shown.map((m) => (
              <li key={m.id}><button onClick={() => void read(m)} aria-current={open?.id === m.id ? "true" : undefined}
                className={`w-full rounded-xl px-3 py-2 text-start ring-1 ${open?.id === m.id ? "bg-brand-50 ring-brand-600" : "bg-white ring-slate-200 hover:bg-slate-50"}`}>
                <div className="flex items-center gap-2 text-sm">
                  {!m.read && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label={t("mail.unread")} />}
                  <span className={`truncate ${m.read ? "" : "font-semibold"}`}>{outgoing && m.to?.length ? `${t("mail.to")}: ${m.to.map((x) => x.name || x.address).join(", ")}` : m.from.name || m.from.address}{m.orig?.from && m.orig.from.address !== m.from.address ? <>{" "}<AppIcon n="forward" /> {m.orig.from.name || m.orig.from.address}</> : ""}</span>
                  <span className="ms-auto shrink-0 text-xs text-slate-500">{m.flagged ? <><AppIcon n="flag" />{" "}</> : ""}{m.attachments ? <><AppIcon n="clip" />{" "}</> : ""}{when(m.date, i18n.language)}</span>
                </div>
                <div className={`truncate text-sm ${m.read ? "text-slate-700" : "font-semibold text-slate-900"}`} dir="auto">{m.subject || t("mail.noSubject")}</div>
                <div className="truncate text-xs text-slate-500" dir="auto">{m.preview}</div>
                {tagOf.get(m.id) && <span className="mt-1 inline-block max-w-full truncate rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700"><AppIcon n="cap" /> {nameOf(tagOf.get(m.id)!)}</span>}
              </button></li>
            ))}
          </ul>
          {next && <Button variant="subtle" className="w-full" disabled={busy} onClick={() => void loadList(true)}>{t("mail.more")}</Button>}
        </section>
        <article className={`min-w-0 rounded-2xl bg-white p-4 ring-1 ring-slate-200 ${open ? "" : "hidden lg:block"}`}>
          {!open ? <p className="text-center text-sm text-slate-500">{t("mail.pick")}</p> : (
            <div className="space-y-3">
              <button className="act lg:hidden" onClick={() => setOpen(null)}>← {t("mail.back")}</button>
              <h2 className="text-lg font-semibold" dir="auto">{open.subject || t("mail.noSubject")}</h2>
              <div className="flex flex-wrap items-center gap-2" data-mail-course>
                {ofMail(open) && <a href={`#/course/${encodeURIComponent(ofMail(open)!)}`} className="inline-block max-w-full truncate rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:underline"><AppIcon n="cap" /> {nameOf(ofMail(open)!)}</a>}
                {sigs.length > 0 && <Select aria-label={t("mail.belongs")} value={ofMail(open) ?? ""} className="!w-auto !max-w-[14rem] !py-1 text-xs" onChange={(e) => { const want = e.target.value; void setMailCourse(open, ofMail(open) ?? "", want).then(() => toast(want ? t("mail.belongsSaved", { name: nameOf(want) }) : t("mail.belongsNone"))); }}>
                  <option value="">{t("mail.belongsPick")}</option>
                  {sigs.map((c) => <option key={c.id} value={c.id}>{c.alias || c.name}</option>)}
                </Select>}
              </div>
              <div className="text-sm text-slate-600">
                <div><b>{open.from.name}</b> &lt;{open.from.address}&gt;{open.orig?.from && open.orig.from.address !== open.from.address && <> <AppIcon n="forward" /> {t("mail.originally")} <b>{open.orig.from.name || open.orig.from.address}</b></>} · {new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(open.date)}</div>
                <div className="text-xs">{t("mail.to")}: {open.to.map((a) => a.name || a.address).join(", ")}{open.cc.length ? ` · ${t("mail.cc")}: ${open.cc.map((a) => a.name || a.address).join(", ")}` : ""}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="subtle" onClick={() => setCompose({ mode: "reply", to: open.from.address, cc: "", subject: `RE: ${open.subject}`, body: "", ref: open })}><AppIcon n="reply" /> {t("mail.reply")}</Button>
                <Button variant="subtle" onClick={() => setCompose({ mode: "replyAll", to: "", cc: "", subject: `RE: ${open.subject}`, body: "", ref: open })}><AppIcon n="reply" /><AppIcon n="reply" /> {t("mail.replyAll")}</Button>
                <Button variant="subtle" onClick={() => setCompose({ mode: "forward", to: "", cc: "", subject: `FW: ${open.subject}`, body: "", ref: open })}><AppIcon n="forward" /> {t("mail.forward")}</Button>
                <Button variant="subtle" onClick={() => void act(() => setFlag(open.id, !open.flagged).then(() => setOpen({ ...open, flagged: !open.flagged })), open.flagged ? t("mail.unflagged") : t("mail.flagged"))}><AppIcon n="flag" /> {open.flagged ? t("mail.unflag") : t("mail.flag")}</Button>
                <Button variant="subtle" onClick={() => void act(() => setRead(open.id, false), t("mail.markedUnread"), true)}><AppIcon n="mail" /> {t("mail.markUnread")}</Button>
                {cur?.well !== "archive" && <Button variant="subtle" onClick={() => void act(() => move(open.id, wellId("archive")), t("mail.archived"), true)}><AppIcon n="archive" /> {t("mail.archive")}</Button>}
                {cur?.well !== "deleteditems" && <Button variant="subtle" onClick={() => void act(() => move(open.id, wellId("deleteditems")), t("mail.deleted"), true)}><AppIcon n="trash" /> {t("mail.delete")}</Button>}
                {open.webLink && <a className="act self-center" href={open.webLink} target="_blank" rel="noreferrer">{t("mail.openOutlook")} <AppIcon n="external" /></a>}
              </div>
              {open.attachments && <p className="text-xs text-slate-500"><AppIcon n="clip" /> {t("mail.attachmentsHint")}</p>}
              <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800" dir="auto">{open.body}</div>
            </div>
          )}
        </article>
      </div>

      {compose && (
        <div ref={composeBox} role="dialog" aria-modal="true" aria-label={t(`mail.mode.${compose.mode}`)} className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={() => setCompose(null)}>
          <form className="max-h-[85dvh] w-full max-w-xl space-y-2 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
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
              <Button type="submit" disabled={busy}>{busy ? "…" : <><AppIcon n="upload" /> {t("mail.send")}</>}</Button>
              <Button type="button" variant="subtle" onClick={() => setCompose(null)}>{t("common.cancel")}</Button>
            </div>
          </form>
        </div>
      )}
      <UniForward />
    </div>
  );
}

/** University mailboxes usually block outside apps; forwarding to a personal account works without anyone's approval. */
function UniForward({ open = false }: { open?: boolean }) {
  const { t } = useTranslation();
  return (
    <details open={open} data-tour="mail-forward" className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer font-medium text-slate-800"><AppIcon n="send" /> {t("mail.fwd.title")}</summary>
      <div className="mt-2 space-y-2 text-slate-700">
        <p>{t("mail.fwd.why")}</p>
        <ol className="list-decimal space-y-1 ps-5">
          <li>{t("mail.fwd.s1")} <a href="https://outlook.office.com/mail/options/mail/forwarding" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">{t("mail.fwd.link")}</a></li>
          <li>{t("mail.fwd.s2")}</li>
          <li>{t("mail.fwd.s3")}</li>
          <li>{t("mail.fwd.s4")}</li>
        </ol>
        <p className="text-xs text-slate-500">{t("mail.fwd.after")}</p>
        <p className="text-xs text-slate-500">{t("mail.fwd.blocked")}</p>
      </div>
    </details>
  );
}
