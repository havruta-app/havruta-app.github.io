import { cleanExam, cleanQuestionNo, type ExamMeta } from "./exams";
import { isDemo } from "../demo/mode";
import { isSealedRef } from "./sealedFile";
/**
 * Decentralised course feed over public Nostr relays (Schnorr-signed events).
 * Rooms are addressed by the deterministic course hash, so only students who can
 * compute it (same institution + course code + semester) find each other.
 * Group posts are AES-GCM encrypted with the group key before they leave the device.
 * Course posts are sealed too, with a key anyone with the course can make (courseSeal.ts); older ones are plain and still read.
 */
import { SimplePool, finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from "nostr-tools";
import { db, getKV, setKV, type Attachment, type Group, type Post, type PostKind } from "../db/db";
import { b64, vault } from "../crypto/vault";
import { enqueue, registerOutboxHandler } from "../sync/outbox";
import { partnerKey } from "./partner";
import { openForCourse, sealForCourse } from "./courseSeal";
import { cleanCard, mergeBoard, type KBoard, type KCard } from "./kanban";
import { applyVote, cleanChoices, cleanPoll, type PollMeta, type PollVote } from "./polls";
import { track } from "../usageLazy";

export const DEFAULT_RELAYS = ["wss://nos.lol", "wss://relay.primal.net", "wss://relay.damus.io", "wss://nostr.mom", "wss://relay.snort.social"];
/** Lists that earlier versions saved as-is; a user holding one of these gets the current defaults. */
const PAST_DEFAULTS = [
  ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.nostr.band"],
  ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net", "wss://relay.nostr.band"],
];
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const KIND = 1; // text note; app + room tags keep it scoped
const APP_TAG = "havruta-v1";

let pool: SimplePool | null = null;
/** Course reviews use their own connections, so a relay doesn't see them next to posts signed with the main key. */
let reviewPool: SimplePool | undefined;
export const getReviewPool = () => (reviewPool ??= new SimplePool());
export const getPool = () => (pool ??= new SimplePool({ enablePing: true, enableReconnect: true })); // a phone that comes back from another app hears new messages again

/** The user's own relay list if they changed it, else the current defaults. */
export async function relays(): Promise<string[]> {
  if (isDemo()) return []; // demo mode talks to no relay
  const saved = await getKV<string[] | null>("settings.relays", null);
  if (!saved?.length || PAST_DEFAULTS.some((d) => sameList(d, saved))) return DEFAULT_RELAYS;
  return saved;
}

/** Nostr identity: secret key kept in the encrypted vault. */
export async function identity(): Promise<{ sk: Uint8Array; pk: string }> {
  let hex = await vault.get("nostr:sk");
  if (!hex) {
    const sk = generateSecretKey();
    hex = await vault.setOnce("nostr:sk", [...sk].map((b) => b.toString(16).padStart(2, "0")).join(""));
  }
  const sk = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
  return { sk, pk: getPublicKey(sk) };
}

async function groupKey(rawB64: string) {
  return crypto.subtle.importKey("raw", b64.decode(rawB64), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptForGroup(rawB64: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await groupKey(rawB64), new TextEncoder().encode(text));
  return `${b64.encode(iv)}.${b64.encode(ct)}`;
}

export async function decryptForGroup(rawB64: string, payload: string) {
  const [iv, ct] = payload.split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64.decode(iv) }, await groupKey(rawB64), b64.decode(ct));
  return new TextDecoder().decode(pt);
}

const KEEP = 3000;
export type GroupEvents = (ev: Event) => Promise<void>;
/** Keep the signed message as it came, for sending again. */
export async function keepEvent(ev: Event, groupId: string) {
  await db.events.put({ id: ev.id, groupId, at: ev.created_at, event: { id: ev.id, pubkey: ev.pubkey, created_at: ev.created_at, kind: ev.kind, tags: ev.tags, content: ev.content, sig: ev.sig } });
  const n = await db.events.where("groupId").equals(groupId).count();
  if (n > KEEP + 200) await db.events.bulkDelete((await db.events.where("groupId").equals(groupId).sortBy("at")).slice(0, n - KEEP).map((x) => x.id));
}

/** Decrypt with the group's key, or with one it had before. */
export async function openWith(g: Pick<Group, "key" | "oldKeys">, content: string): Promise<string> {
  let last: unknown;
  for (const k of [g.key, ...(g.oldKeys ?? [])]) { try { return await decryptForGroup(k, content); } catch (e) { last = e; } }
  throw last;
}

/**
 * The same for a signed message, minding who was taken out of the group: what they write later counts only with the key
 * the group has now, which they can have only from a new invitation.
 */
export async function openFrom(g: Pick<Group, "key" | "oldKeys" | "removed" | "keyAt">, ev: Pick<Event, "pubkey" | "created_at" | "content">): Promise<string> {
  return g.removed?.includes(ev.pubkey) && ev.created_at > (g.keyAt ?? 0) ? decryptForGroup(g.key, ev.content) : openWith(g, ev.content);
}

interface Draft { courseHash: string; kind: PostKind; title?: string; body: string; tags: string[]; authorName?: string; groupId?: string; staffName?: string; parentId?: string; attachments?: Attachment[]; exam?: ExamMeta; questionNo?: number; courseKey?: string; poll?: PollMeta }

export async function createPost(d: Draft): Promise<Post> {
  track("post");
  const { sk, pk } = await identity();
  // A file key only ever travels inside an encrypted group post.
  if (!d.groupId && d.attachments) d = { ...d, attachments: d.attachments.map(({ sealed: _s, ...a }) => a) };
  let content = JSON.stringify({ title: d.title, body: d.body, kind: d.kind, name: d.authorName, staff: d.staffName, files: d.attachments?.length ? d.attachments : undefined, exam: d.exam, q: d.questionNo, poll: d.poll });
  let tags: string[][] = [["t", APP_TAG], ["r", d.courseHash], ...d.tags.map((t) => ["unit", t])];
  if (d.parentId) tags.push(["e", d.parentId, "", "reply"]); // NIP-10 reply marker
  // Public posts also carry the course's cross-semester id, so next year's students find them.
  if (!d.groupId && d.courseKey) tags.push(["r", d.courseKey], ["ck", d.courseKey]);
  if (!d.groupId && d.kind === "past_exam") tags.push(["l", "past_exam"]);
  if (d.groupId) {
    const g = await db.groups.get(d.groupId);
    if (!g) throw new Error("NO_GROUP");
    content = await encryptForGroup(g.key, content);
    tags.push(["g", d.groupId]);
  } else {
    // The topics go inside as well. Without a course to take the key from, the post goes out as it always did.
    const sealed = await sealForCourse(d, JSON.stringify({ ...JSON.parse(content), units: d.tags.length ? d.tags : undefined }));
    if (sealed) { content = sealed; tags = tags.filter((t) => t[0] !== "unit"); }
  }
  const ev = finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags, content }, sk);
  const post: Post = { id: ev.id, courseHash: d.courseHash, kind: d.kind, author: pk, authorName: d.authorName, title: d.title, body: d.body, tags: d.tags, createdAt: ev.created_at, upvotes: 0, voters: [], pending: true, groupId: d.groupId, staffClaim: d.staffName, parentId: d.parentId, attachments: d.attachments, exam: d.exam, questionNo: d.questionNo, courseKey: d.groupId ? undefined : d.courseKey, poll: d.poll };
  await db.posts.put(post);
  await enqueue("nostr-publish", ev);
  return post;
}

registerOutboxHandler("nostr-publish", async (ev: Event) => {
  const results = await Promise.allSettled((ev.tags.some((t) => t[1] === "havruta-review") ? getReviewPool() : getPool()).publish(await relays(), ev));
  if (!results.some((r) => r.status === "fulfilled")) throw new Error("No relay accepted the event");
  if (ev.kind === KIND) await db.posts.update(ev.id, { pending: false });
  const gid = ev.kind === KIND && ev.tags.find((t) => t[0] === "g")?.[1];
  if (gid && (await db.groups.get(gid))) await keepEvent(ev, gid);
});

const keyTags = (p: Post) => (p.courseKey && !p.groupId ? [["r", p.courseKey]] : []);

/** Teaching staff mark an answer as verified: a reaction carrying the staff member's Moodle name. */
export async function verifyAsStaff(post: Post, staffName: string) {
  const { sk, pk } = await identity();
  const ev = finalizeEvent({ kind: 7, created_at: Math.floor(Date.now() / 1000), tags: [["e", post.id], ["p", post.author], ["t", APP_TAG], ["r", post.courseHash], ...keyTags(post), ["havruta", "verified"], ["staff", staffName]], content: "✓" }, sk);
  await db.posts.update(post.id, { staffVerifications: { ...(post.staffVerifications ?? {}), [pk]: staffName } });
  await enqueue("nostr-publish", ev);
}

/** Upvote = NIP-25 reaction ("+") referencing the post. */
export async function upvote(post: Post) {
  if (post.votedByMe) return;
  const { sk, pk } = await identity();
  const ev = finalizeEvent({ kind: 7, created_at: Math.floor(Date.now() / 1000), tags: [["e", post.id], ["p", post.author], ["t", APP_TAG], ["r", post.courseHash], ...keyTags(post)], content: "+" }, sk);
  await recordVote(post.id, pk, true);
  await enqueue("nostr-publish", ev);
}

/** Send board cards to the group, encrypted with the group key; the local board is updated first. */
export async function publishKanban(groupId: string, cards: KCard[]) {
  const g = await db.groups.get(groupId);
  if (!g || !cards.length) return;
  await saveKanban(groupId, cards);
  const { sk } = await identity();
  const content = await encryptForGroup(g.key, JSON.stringify({ cards }));
  const ev = finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [["t", APP_TAG], ["r", g.courseHash], ["g", groupId], ["k", "kanban"]], content }, sk);
  await enqueue("nostr-publish", ev);
}

async function saveKanban(groupId: string, cards: KCard[]) {
  await db.transaction("rw", db.kv, async () => {
    const board = await getKV<KBoard>(`kanban.${groupId}`, {});
    await setKV(`kanban.${groupId}`, mergeBoard(board, cards));
  });
}

/** Partner mode: checklist, links and the hand-in mark of one assignment, encrypted with the group's key. */
export async function publishPartner(groupId: string, assignId: number, cards: KCard[]) {
  const g = await db.groups.get(groupId);
  if (!g || !cards.length) return;
  await savePartner(groupId, assignId, cards);
  const { sk } = await identity();
  const content = await encryptForGroup(g.key, JSON.stringify({ a: assignId, cards }));
  await enqueue("nostr-publish", finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [["t", APP_TAG], ["r", g.courseHash], ["g", groupId], ["k", "partner"]], content }, sk));
}
async function savePartner(groupId: string, assignId: number, cards: KCard[]) {
  const key = partnerKey(groupId, assignId);
  await db.transaction("rw", db.kv, async () => { await setKV(key, mergeBoard(await getKV<KBoard>(key, {}), cards)); });
}

/** Vote in a poll (an empty list withdraws the vote). Signed; inside a group it is also encrypted. */
export async function castVote(post: Post, choices: number[]) {
  if (!post.poll) return;
  const c = cleanChoices(choices, post.poll);
  if (!c) return;
  const { sk, pk } = await identity();
  let content = JSON.stringify({ c });
  const tags: string[][] = [["t", APP_TAG], ["r", post.courseHash], ...keyTags(post), ["e", post.id], ["k", "poll-vote"]];
  if (post.groupId) {
    const g = await db.groups.get(post.groupId);
    if (!g) return;
    content = await encryptForGroup(g.key, content);
    tags.push(["g", post.groupId]);
  }
  // A vote must be newer than my previous one, even when I change it within the same second.
  const prevAt = (await db.posts.get(post.id))?.pollVotes?.[pk]?.at ?? 0;
  const ev = finalizeEvent({ kind: KIND, created_at: Math.max(Math.floor(Date.now() / 1000), prevAt + 1), tags, content }, sk);
  await recordPollVote(post.id, pk, { c, at: ev.created_at, id: ev.id });
  await enqueue("nostr-publish", ev);
}

async function recordPollVote(postId: string, voter: string, vote: PollVote): Promise<boolean> {
  return db.transaction("rw", db.posts, async () => {
    const p = await db.posts.get(postId);
    if (!p?.poll) return false;
    const votes = applyVote(p.pollVotes ?? {}, voter, vote, p.poll);
    if (votes !== p.pollVotes) await db.posts.update(postId, { pollVotes: votes });
    return true;
  });
}

async function ingestPollVote(ev: Event) {
  const target = ev.tags.find((t) => t[0] === "e")?.[1];
  if (!target) return;
  const p = await db.posts.get(target);
  if (!p) {
    // The vote came before the poll: keep it (bounded) until the poll arrives.
    const key = `pollvotes.parked.${target}`;
    const parked = await getKV<Event[]>(key, []);
    if (parked.length < 300 && !parked.some((x) => x.id === ev.id)) await setKV(key, [...parked, ev]);
    return;
  }
  if (!p.poll) return;
  let raw = ev.content;
  if (p.groupId) {
    const g = await db.groups.get(p.groupId);
    if (!g || ev.tags.find((t) => t[0] === "g")?.[1] !== p.groupId) return;
    try { raw = await openWith(g, raw); } catch { return; }
  }
  try {
    const c = cleanChoices((JSON.parse(raw) as { c?: unknown }).c, p.poll);
    if (c) await recordPollVote(p.id, ev.pubkey, { c, at: ev.created_at, id: ev.id });
  } catch { /* not a vote */ }
}

/** The group messages that are not posts: board cards, partner lists, members and new keys. True when it was one. */
async function ingestGroup(ev: Event, g: Group, what: string | undefined, raw: string): Promise<boolean> {
  if (what === "rekey") {
    const m = await import("./groupSync");
    if (await m.takeRekey(ev, g)) void m.syncGroup(g.id, ingestGroupEvent, true).catch(() => {}); // what was written with the new key came before it
    return true;
  }
  if (what !== "kanban" && what !== "partner" && what !== "member") return false;
  let p: { a?: unknown; cards?: unknown; name?: unknown; dev?: unknown };
  try { p = JSON.parse(raw); } catch { return true; }
  if (what === "member") {
    await (await import("./groupSync")).addMember(g.id, { pk: ev.pubkey, name: typeof p.name === "string" ? p.name.slice(0, 60) : "", at: ev.created_at, ...(typeof p.dev === "string" && p.dev ? { devs: [p.dev.slice(0, 16)] } : {}) });
    return true;
  }
  const cards = Array.isArray(p.cards) ? p.cards.slice(0, 50).map(cleanCard).filter((c): c is KCard => !!c) : [];
  if (!cards.length) return true;
  if (what === "kanban") await saveKanban(g.id, cards);
  else if (Number.isInteger(p.a) && (!g.pair || g.pair.a === p.a)) await savePartner(g.id, p.a as number, cards);
  return true;
}
const ingestGroupEvent: GroupEvents = async (ev) => ingest(ev, (await identity()).pk);

export async function ingest(ev: Event, myPk: string) {
  if (!verifyEvent(ev)) return;
  const groupId = ev.tags.find((t) => t[0] === "g")?.[1], what = ev.tags.find((t) => t[0] === "k")?.[1];
  let raw = ev.content;
  if (groupId && ev.kind === KIND) {
    const g = await db.groups.get(groupId);
    if (!g || (await db.events.get(ev.id))) return; // not a member, or read before
    try { raw = await openFrom(g, ev); } catch { return; }
    if (g.removed?.includes(ev.pubkey) && ev.created_at > (g.keyAt ?? 0)) await db.groups.update(g.id, { removed: g.removed.filter((x) => x !== ev.pubkey) }); // invited again
    await keepEvent(ev, groupId);
    if (await ingestGroup(ev, g, what, raw)) return;
  }
  if (what === "poll-vote") { await ingestPollVote(ev); return; }
  // A post can carry two room ids: the semester's (courseHash) and the course's across semesters ("ck").
  const ck = ev.tags.find((t) => t[0] === "ck")?.[1];
  const rooms = ev.tags.filter((t) => t[0] === "r").map((t) => t[1]);
  const courseHash = rooms.find((r) => r !== ck);
  const courseKey = ck && rooms.includes(ck) ? ck : undefined;
  if (!courseHash) return;
  if (ev.kind === 7) {
    const target = ev.tags.find((t) => t[0] === "e")?.[1];
    const seenKey = `vote.${ev.id}`;
    if (!target || (await getKV(seenKey, false))) return;
    await setKV(seenKey, true);
    const p = await db.posts.get(target);
    if (!p) return;
    const staffName = ev.tags.find((t) => t[0] === "staff")?.[1];
    if (ev.tags.some((t) => t[0] === "havruta" && t[1] === "verified") && staffName) {
      await db.posts.update(target, { staffVerifications: { ...(p.staffVerifications ?? {}), [ev.pubkey]: staffName.slice(0, 80) } });
    } else if (ev.content === "+") {
      await recordVote(target, ev.pubkey, ev.pubkey === myPk);
    }
    return;
  }
  if (await db.posts.get(ev.id)) return;
  const parentId = ev.tags.find((t) => t[0] === "e" && t[3] === "reply")?.[1];
  let parsed: { title?: string; body?: string; kind?: PostKind; name?: string; staff?: string; files?: unknown; exam?: unknown; q?: unknown; poll?: unknown; units?: unknown };
  if (!groupId) {
    const open = await openForCourse({ courseHash, courseKey }, raw);
    if (open === null) return; // sealed for a course that isn't here
    raw = open;
  }
  try { parsed = JSON.parse(raw); } catch { return; }
  if (!parsed.body) return;
  const blocked = await getKV<string[]>("moderation.blockedAuthors", []);
  await db.posts.put({
    id: ev.id, courseHash, courseKey: groupId ? undefined : courseKey, kind: parsed.kind ?? "discussion", author: ev.pubkey, authorName: parsed.name?.slice(0, 60),
    title: parsed.title?.slice(0, 200), body: parsed.body.slice(0, 20_000), tags: (Array.isArray(parsed.units) ? parsed.units.filter((u): u is string => typeof u === "string").slice(0, 10).map((u) => u.slice(0, 120)) : ev.tags.filter((t) => t[0] === "unit").map((t) => t[1])),
    createdAt: ev.created_at, upvotes: 0, voters: [], groupId, hidden: blocked.includes(ev.pubkey), staffClaim: parsed.staff?.slice(0, 80),
    parentId, attachments: cleanAttachments(parsed.files),
    // A "past exam" without valid details is shown as a discussion.
    ...(() => { const exam = parsed.kind === "past_exam" ? cleanExam(parsed.exam) : undefined; return parsed.kind === "past_exam" && !exam ? { kind: "discussion" as const } : { exam }; })(),
    questionNo: parentId ? cleanQuestionNo(parsed.q) : undefined,
    poll: parentId ? undefined : cleanPoll(parsed.poll),
  });
  const parkedVotes = await getKV<Event[]>(`pollvotes.parked.${ev.id}`, []);
  for (const v of parkedVotes) await ingestPollVote(v);
  if (parkedVotes.length) await db.kv.delete(`pollvotes.parked.${ev.id}`);
  const parked = await getKV<string[]>(`votes.parked.${ev.id}`, []);
  for (const v of parked) await recordVote(ev.id, v, v === myPk);
  if (parked.length) await db.kv.delete(`votes.parked.${ev.id}`);
}

/** One vote per pubkey; the count is derived from the voter list. */
async function recordVote(postId: string, voter: string, mine: boolean) {
  await db.transaction("rw", db.posts, db.kv, async () => {
    const p = await db.posts.get(postId);
    if (!p) {
      // Relays can deliver a reaction before the post it points at: keep it until the post arrives.
      const parked = await getKV<string[]>(`votes.parked.${postId}`, []);
      if (!parked.includes(voter)) await setKV(`votes.parked.${postId}`, [...parked, voter]);
      return;
    }
    const voters = p.voters ?? [];
    if (voters.includes(voter)) return;
    // Posts stored before voter lists existed keep their old count as a floor.
    const next = [...voters, voter];
    await db.posts.update(postId, { voters: next, upvotes: Math.max(p.upvotes, voters.length) + 1, votedByMe: p.votedByMe || mine });
  });
}

/** Attachments come from other people: keep only well-formed https links. */
export function cleanAttachments(raw: unknown): Attachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Attachment[] = [];
  for (const a of raw.slice(0, 5)) {
    if (!a || typeof a.url !== "string" || typeof a.name !== "string") continue;
    let url: URL;
    try { url = new URL(a.url); } catch { continue; }
    if (url.protocol !== "https:") continue;
    out.push({ name: a.name.slice(0, 120), url: url.toString(), size: typeof a.size === "number" ? a.size : undefined, sealed: isSealedRef(a.sealed) ? { k: a.sealed.k, iv: a.sealed.iv, sha256: a.sealed.sha256 } : undefined });
  }
  return out.length ? out : undefined;
}

/** Live subscription to one course room. Returns an unsubscribe function. */
export async function subscribeCourse(courseHash: string, courseKey?: string, opts: { exams?: boolean; groupId?: string; altKey?: string } = {}): Promise<() => void> {
  const { pk } = await identity();
  const pool = getPool();
  const urls = await relays();
  const onevent = (ev: Event) => { void ingest(ev, pk); };
  const since = Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 120, keys = courseKey ? [courseKey, ...(opts.altKey ? [opts.altKey] : [])] : [];
  const subs = [pool.subscribeMany(urls, { kinds: [KIND, 7], "#r": [courseHash, ...keys], since, limit: 500 }, { onevent })];
  if (opts.exams && courseKey) {
    // Past exams from every semester, however old, and the reactions on them.
    subs.push(pool.subscribeMany(urls, { kinds: [KIND], "#r": keys, "#l": ["past_exam"], limit: 500 }, { onevent }));
    subs.push(pool.subscribeMany(urls, { kinds: [7], "#r": keys, limit: 1000 }, { onevent }));
  }
  if (opts.groupId) {
    const g = await db.groups.get(opts.groupId);
    subs.push(pool.subscribeMany(urls, { kinds: [KIND], "#g": [opts.groupId], limit: 500 }, { onevent }));
    if (g) void import("./groupSync").then(async (m) => { await m.syncGroup(g.id, ingestGroupEvent); const now = await db.groups.get(g.id); if (now) await m.sayImIn(now); }).catch((e) => console.warn("group sync", e));
  }
  return () => subs.forEach((s) => s.close());
}
