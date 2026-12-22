/**
 * Course announcements and forums from Moodle.
 * Announcements are the "news" forum (staff posts); other forums are discussions between students and staff.
 * Kept in the discussions table as a cache: refreshed on every sync, newest first. Whether you read
 * something is remembered on this device only. A course that does not allow forum calls is skipped quietly.
 */
import { db, type Account, type Discussion } from "../db/db";
import { decodeEntities } from "../util/text";
import type { MoodleClient, RawDiscussion } from "./client";
import { pool } from "./submission";
import { trackDiscussions } from "./diffEngine";

export type ForumKind = Discussion["kind"];
export const forumKind = (f: { type?: string; name?: string }): ForumKind =>
  f.type === "news" || /^(news|announcements?|הודעות|לוח מודעות|הכרזות)/i.test((f.name ?? "").trim()) ? "announcement" : "forum";

/** One Moodle discussion → our record. Exported for tests. */
export function toDiscussion(courseId: string, forum: { id: number; name: string; kind: ForumKind }, d: RawDiscussion, prev?: Discussion): Discussion {
  const modified = d.timemodified ?? d.modified ?? d.created ?? 0;
  return {
    id: `${courseId}:${d.discussion}`,
    courseId, forumId: forum.id, forumName: decodeEntities(forum.name), kind: forum.kind,
    discussionId: d.discussion,
    subject: decodeEntities(d.name || d.subject || ""),
    message: (d.message ?? "").slice(0, 20_000),
    author: d.userfullname ?? "",
    created: d.created ?? modified,
    modified,
    replies: Number(d.numreplies) || 0,
    pinned: !!d.pinned,
    // Unread again only when something new was added after it was read.
    read: prev?.read && prev.modified >= modified ? true : undefined,
  };
}

/** Most announcement forums first, then at most two discussion forums, per course (keeps sync quick). */
export function pickForums<T extends { course: number; type: string; name: string }>(forums: T[]): T[] {
  const out: T[] = [];
  const byCourse = new Map<number, T[]>();
  for (const f of forums) byCourse.set(f.course, [...(byCourse.get(f.course) ?? []), f]);
  for (const list of byCourse.values()) {
    out.push(...list.filter((f) => forumKind(f) === "announcement").slice(0, 2));
    out.push(...list.filter((f) => forumKind(f) === "forum" && f.type !== "qanda" && f.type !== "single").slice(0, 2));
  }
  return out;
}

/** Fetches announcements and recent discussions for the account's courses. Never throws. */
export async function syncForums(client: MoodleClient, account: Account, moodleIds: number[]): Promise<boolean> {
  if (!moodleIds.length) return true;
  let forums;
  try { forums = await client.forumsByCourses(moodleIds); }
  catch { return false; }
  let ok = true;
  if (!Array.isArray(forums)) return false; // an odd reply from this site: skip forums, keep syncing the rest
  await pool(pickForums(forums), 4, async (f) => {
    const courseId = `${account.id}:${f.course}`;
    const kind = forumKind(f);
    try {
      const raw = await client.forumDiscussions(f.id, kind === "announcement" ? 15 : 10);
      const prev = new Map((await db.discussions.where("courseId").equals(courseId).filter((x) => x.forumId === f.id).toArray()).map((x) => [x.id, x]));
      const next = raw.filter((d) => d && d.discussion).map((d) => toDiscussion(courseId, { id: f.id, name: f.name, kind }, d, prev.get(`${courseId}:${d.discussion}`)));
      await db.transaction("rw", db.discussions, async () => {
        const keep = new Set(next.map((d) => d.id));
        await db.discussions.bulkDelete([...prev.keys()].filter((id) => !keep.has(id)));
        await db.discussions.bulkPut(next);
      });
      await trackDiscussions(courseId, f.id, next);
    } catch { ok = false; /* this forum is closed to the web service for students: skip it */ }
  });
  return ok;
}

export const discussionUrl = (site: string, discussionId: number) => `${site.replace(/\/+$/, "")}/mod/forum/discuss.php?d=${discussionId}`;
export const markRead = (id: string) => db.discussions.update(id, { read: true });
export const markAllRead = (courseId?: string, only: (courseId: string) => boolean = () => true) =>
  (courseId ? db.discussions.where("courseId").equals(courseId) : db.discussions.toCollection()).filter((d) => !d.read && only(d.courseId)).modify({ read: true });

export async function loadPosts(client: MoodleClient, d: Discussion) {
  const { posts } = await client.discussionPosts(d.discussionId);
  return threadOrder((posts ?? []).map((p) => ({ id: p.id, parentid: p.parentid || 0, subject: decodeEntities(p.subject ?? ""), message: p.message ?? "", author: p.author?.fullname ?? "", time: p.timecreated, attachments: p.attachments ?? [], canReply: p.capabilities?.reply !== false, depth: 0 })));
}

/** Posts in thread order: each reply right under its parent, depth = nesting level (capped for display by the caller). */
export function threadOrder<T extends { id: number; parentid: number; time: number; depth: number }>(posts: T[]): T[] {
  const ids = new Set(posts.map((p) => p.id));
  const kids = new Map<number, T[]>();
  for (const p of posts) { const k = ids.has(p.parentid) ? p.parentid : 0; kids.set(k, [...(kids.get(k) ?? []), p]); }
  const out: T[] = [];
  const walk = (parent: number, depth: number) => {
    for (const p of (kids.get(parent) ?? []).sort((a, b) => a.time - b.time || a.id - b.id)) { out.push({ ...p, depth }); if (p.id !== parent) walk(p.id, depth + 1); }
  };
  walk(0, 0);
  return out;
}

/** A plain-text reply as safe Moodle HTML: escaped, paragraphs from blank lines, line breaks kept. */
export function replyHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return text.trim().split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`).join("");
}

/** "Re: subject", without stacking "Re: Re:". */
export const replySubject = (s: string) => (/^re:/i.test(s.trim()) ? s.trim() : `Re: ${s.trim()}`).slice(0, 255);
export type ForumPost = Awaited<ReturnType<typeof loadPosts>>[number];
