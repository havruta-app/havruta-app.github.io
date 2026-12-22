/**
 * Staff announcements and course forums, read inside Havruta.
 * With a courseId: that course's tab. Without: every visible course, newest first (#/messages).
 * Lists come from the local cache (filled on sync); opening a discussion loads its replies from Moodle when online.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Discussion } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { discussionUrl, loadPosts, markAllRead, markRead, replyHtml, replySubject, threadOrder, type ForumPost } from "../moodle/forums";
import { isDemo } from "../demo/mode";
import { toast } from "./fx";
import MessageDigest from "./MessageDigest";
import { DegreeSwitch } from "./Degrees";
import { useLens, type Sees } from "../grades/degreeStore";
import { clientFor } from "../moodle/sync";
import { safeHref } from "../lib/safe";
import { SafeHtml, htmlText } from "./SafeHtml";
import { Button, Card } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const when = (sec: number, lang: string) => {
  const d = Date.now() / 1000 - sec;
  const rtf = new Intl.RelativeTimeFormat(lang === "he" ? "he" : "en", { numeric: "auto" });
  if (d < 3600) return rtf.format(-Math.max(1, Math.round(d / 60)), "minute");
  if (d < 86400) return rtf.format(-Math.round(d / 3600), "hour");
  if (d < 7 * 86400) return rtf.format(-Math.round(d / 86400), "day");
  return new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short", year: d > 300 * 86400 ? "numeric" : undefined }).format(sec * 1000);
};

/** The newest items across courses: for the dashboard. */
const everything: Sees = () => true;
export function useRecentDiscussions(limit = 5, sees = everything) {
  const prefs = useCoursePrefs();
  return useLiveQuery(async () => (await db.discussions.orderBy("modified").reverse().filter((d) => !isHidden(d.courseId, prefs) && sees(d.courseId)).limit(limit).toArray()), [limit, prefs, sees]);
}

export function Announcements({ courseId, initialOpen }: { courseId?: string; initialOpen?: string }) {
  const { t, i18n } = useTranslation();
  const prefs = useCoursePrefs();
  const [openId, setOpenId] = useState<string | null>(initialOpen ?? null);
  useEffect(() => { if (initialOpen) void markRead(initialOpen); }, [initialOpen]);
  const [filter, setFilter] = useState<"all" | "announcement" | "forum" | "unread">("all");
  const data = useLiveQuery(async () => {
    const list = courseId ? await db.discussions.where("courseId").equals(courseId).toArray() : await db.discussions.toArray();
    const courses = await db.courses.toArray();
    return { list, courses };
  }, [courseId]);
  const lens = useLens();
  if (!data || !lens.ready) return null;
  const visible = data.list.filter((d) => courseId || (!isHidden(d.courseId, prefs) && lens.sees(d.courseId)));
  const degrees = !courseId && <DegreeSwitch tracks={lens.tracks} view={lens.view} onView={(v) => void lens.setView(v)} />;
  const shown = visible
    .filter((d) => filter === "all" || (filter === "unread" ? !d.read : d.kind === filter))
    // Staff announcements first (pinned on top), then discussions; newest first in each.
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "announcement" ? -1 : 1) || Number(!!b.pinned) - Number(!!a.pinned) || b.modified - a.modified);
  const unread = visible.filter((d) => !d.read).length;
  const cname = (id: string) => courseName(data.courses.find((c) => c.id === id), prefs);
  const open = shown.find((d) => d.id === openId) ?? visible.find((d) => d.id === openId);

  if (!visible.length) {
    return (
      <div className="space-y-3">{degrees}<Card className="py-10 text-center">
        <IconBadge n="megaphone" tone="violet" size={56} />
        <p className="mt-2 font-medium text-slate-700">{t("forums.emptyTitle")}</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{t("forums.emptyBody")}</p>
      </Card></div>
    );
  }

  const digestMsgs = visible.filter((d) => d.modified > Date.now() / 1000 - 30 * 86400).map((d) => ({ id: d.id, courseId: d.courseId, subject: d.subject, text: htmlText(d.message), created: d.created }));

  return (
    <div className="space-y-3">
      {degrees}
      <MessageDigest msgs={digestMsgs} />
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label={t("forums.filter")} className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {(["all", "announcement", "forum", "unread"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}
              className={`min-h-9 rounded-lg px-3 text-sm transition ${filter === f ? "bg-white font-semibold text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
              {t(`forums.f.${f}`)}{f === "unread" && unread ? ` (${unread})` : ""}
            </button>
          ))}
        </div>
        {unread > 0 && <button type="button" onClick={() => void markAllRead(courseId, (id) => !!courseId || (!isHidden(id, prefs) && lens.sees(id)))} className="ms-auto text-sm text-brand-700 hover:underline"><AppIcon n="check" /> {t("forums.markAll")}</button>}
      </div>
      {shown.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">{t("forums.noneHere")}</p> : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {shown.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => { setOpenId(d.id); if (!d.read) void markRead(d.id); }}
                className={`flex w-full items-start gap-3 px-4 py-3 text-start transition hover:bg-slate-50 ${openId === d.id ? "bg-brand-50/60" : ""}`}>
                <span className="relative mt-0.5 text-lg" aria-hidden>{d.kind === "announcement" ? <AppIcon n="megaphone" /> : <AppIcon n="chat" />}
                  {!d.read && <span className="absolute -end-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-brand-600 ring-2 ring-white" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className={`break-words ${d.read ? "text-slate-700" : "font-semibold text-slate-900"}`}>{d.subject}</span>
                    {d.pinned && <span className="text-xs" title={t("forums.pinned")}><AppIcon n="pin" /></span>}
                    {d.kind === "announcement" && <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-800 ring-1 ring-sky-200">{t("forums.staff")}</span>}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500" dir="auto">{htmlText(d.message)}</span>
                  <span className="mt-1 block text-[11px] text-slate-400">
                    {!courseId && <><span className="font-medium text-slate-500">{cname(d.courseId)}</span> · </>}
                    {d.author && <>{d.author} · </>}{when(d.modified, i18n.language)}{d.replies > 0 && <> · {t("forums.replies", { count: d.replies })}</>}
                  </span>
                </span>
                {!d.read && <span className="sr-only">{t("forums.unread")}</span>}
              </button>
              {open?.id === d.id && <Reader d={d} onClose={() => setOpenId(null)} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Reader({ d, onClose }: { d: Discussion; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const account = useLiveQuery(async () => { const c = await db.courses.get(d.courseId); return c ? db.accounts.get(c.accountId) : undefined; }, [d.courseId]);
  const [posts, setPosts] = useState<ForumPost[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const site = account?.siteUrl;
  const moodle = site ? safeHref(discussionUrl(site, d.discussionId)) : undefined;
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const more = async () => {
    if (!account) return;
    setState("loading");
    try { const list = isDemo() ? [{ id: d.discussionId, parentid: 0, subject: d.subject, message: d.message, author: d.author ?? "", time: d.created, attachments: [], canReply: true, depth: 0 }] : await loadPosts(await clientFor(account), d); setPosts(list); setState("idle"); return list; } catch { setState("error"); }
  };
  async function send(parent: ForumPost) {
    if (!account || !text.trim()) return;
    setSending(true);
    try {
      const html = replyHtml(text);
      if (isDemo()) {
        setPosts(threadOrder([...(posts ?? []), { id: Date.now(), parentid: parent.id, subject: replySubject(parent.subject || d.subject), message: html, author: t("forums.you"), time: Math.floor(Date.now() / 1000), attachments: [], canReply: true, depth: 0 }]));
      } else {
        const c = await clientFor(account);
        await c.replyPost(parent.id, replySubject(parent.subject || d.subject), html);
        setPosts(await loadPosts(c, d));
        await db.discussions.update(d.id, { replies: d.replies + 1 });
      }
      setReplyTo(null); setText(""); toast(t("forums.sent"));
    } catch (e) {
      toast(/nopermission|capability|cannotreply|accessexception/i.test(String((e as { code?: string })?.code ?? e)) ? t("forums.noPermission") : t("forums.sendFail"), 5000);
    } finally { setSending(false); }
  }
  return (
    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-4">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 flex-1 break-words text-base font-bold text-slate-900" dir="auto">{d.subject}</h3>
          {moodle && <a href={moodle} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-700 hover:underline"><AppIcon n="external" /> {t("forums.openMoodle")}</a>}
          <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-sm text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>
        </div>
        <p className="text-xs text-slate-500">{d.forumName}{d.author && <> · {d.author}</>} · {new Date(d.created * 1000).toLocaleString(i18n.language === "he" ? "he-IL" : "en-GB")}</p>
        {posts ? (
          <ol className="space-y-3">
            {posts.map((p) => (
              <li key={p.id} className="rounded-xl bg-white p-3 ring-1 ring-slate-200" style={{ marginInlineStart: `${Math.min(p.depth, 4) * 1}rem` }}>
                <div className="text-xs text-slate-500"><span className="font-medium text-slate-700">{p.author}</span> · {new Date(p.time * 1000).toLocaleString(i18n.language === "he" ? "he-IL" : "en-GB")}</div>
                <SafeHtml html={p.message} />
                {p.attachments.length > 0 && <ul className="mt-2 flex flex-wrap gap-2">{p.attachments.map((a) => (
                  <li key={a.fileurl}><AttachmentLink name={a.filename} url={a.fileurl} accountId={account?.id} /></li>
                ))}</ul>}
                {p.canReply && replyTo !== p.id && (
                  <button type="button" onClick={() => { setReplyTo(p.id); setText(""); }} className="mt-2 text-xs font-medium text-brand-700 hover:underline"><AppIcon n="reply" /> {t("forums.reply")}</button>
                )}
                {replyTo === p.id && (
                  <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); void send(p); }}>
                    <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 8000))} rows={3} dir="auto" autoFocus
                      aria-label={t("forums.replyTo", { name: p.author })} placeholder={t("forums.replyPh")}
                      className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600" />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="submit" disabled={!text.trim() || sending}>{sending ? t("common.loading") : t("forums.send")}</Button>
                      <Button type="button" variant="ghost" onClick={() => setReplyTo(null)}>{t("extend.cancel")}</Button>
                      <span className="text-xs text-slate-500">{t("forums.publicNote")}</span>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <>
            <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200"><SafeHtml html={d.message} /></div>
            {(d.replies > 0 || account) && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="subtle" onClick={() => void more()} disabled={state === "loading" || !navigator.onLine}>
                  {state === "loading" ? t("common.loading") : d.replies > 0 ? t("forums.loadReplies", { count: d.replies }) : t("forums.loadFull")}
                </Button>
                {account && <Button variant="ghost" onClick={async () => { const list = await more(); if (list?.[0]) setReplyTo(list[0].id); }} disabled={state === "loading" || !navigator.onLine}><AppIcon n="reply" /> {t("forums.reply")}</Button>}
                {state === "error" && <span className="text-xs text-red-700">{t("forums.loadError")}</span>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Forum attachments are Moodle files: opened through the account's token, like course materials. */
function AttachmentLink({ name, url, accountId }: { name: string; url: string; accountId?: string }) {
  const open = async () => {
    const acc = accountId ? await db.accounts.get(accountId) : undefined;
    const href = acc ? (await clientFor(acc)).fileUrl(url) : url;
    const safe = safeHref(href);
    if (safe) window.open(safe, "_blank", "noopener,noreferrer");
  };
  return <button type="button" onClick={() => void open()} className="inline-flex max-w-full items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-700 hover:bg-slate-200"><AppIcon n="clip" /> <span className="truncate">{name}</span></button>;
}

export default Announcements;
