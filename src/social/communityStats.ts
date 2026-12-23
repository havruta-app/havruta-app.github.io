/**
 * Community numbers from what Havruta already publishes on public Nostr relays (posts, reactions,
 * open groups, shared links), for the owner's panel. Counts only: no content is read or decrypted.
 * Relays keep what they choose and cap answers, so these are lower bounds.
 */
import type { Event } from "nostr-tools";

export interface CommunityStats {
  authors: number; posts: number; groupMessages: number; reactions: number; openGroups: number; sharedLinks: number; courses: number;
  daily: { day: string; posts: number; authors: number }[];
}

const tag = (e: Event, k: string) => e.tags.find((t) => t[0] === k)?.[1];

export function summarise(events: Event[], days: number, now = Date.now()): CommunityStats {
  const since = now / 1000 - days * 86400;
  const seen = new Set<string>();
  const ev = events.filter((e) => e.created_at >= since && !seen.has(e.id) && seen.add(e.id));
  const notes = ev.filter((e) => e.kind === 1 && tag(e, "t") === "havruta-v1");
  const posts = notes.filter((e) => !tag(e, "g"));
  const groupMessages = notes.filter((e) => !!tag(e, "g") && !["member", "rekey"].includes(tag(e, "k") ?? "")); // not the app's own notes
  const reactions = ev.filter((e) => e.kind === 7 && tag(e, "t") === "havruta-v1");
  const openGroups = new Set(ev.filter((e) => e.kind === 30078 && tag(e, "k") === "open-group").map((e) => tag(e, "d")));
  const sharedLinks = ev.filter((e) => e.kind === 30078 && tag(e, "t") === "havruta-share-v1");
  const authors = new Set([...notes, ...reactions].map((e) => e.pubkey));
  const courses = new Set(posts.map((e) => tag(e, "r")).filter(Boolean));
  const byDay = new Map<string, { posts: number; authors: Set<string> }>();
  for (const e of notes) {
    const day = new Date(e.created_at * 1000).toISOString().slice(0, 10);
    const d = byDay.get(day) ?? { posts: 0, authors: new Set<string>() };
    d.posts++; d.authors.add(e.pubkey); byDay.set(day, d);
  }
  return {
    authors: authors.size, posts: posts.length, groupMessages: groupMessages.length, reactions: reactions.length,
    openGroups: openGroups.size, sharedLinks: sharedLinks.length, courses: courses.size,
    daily: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, posts: d.posts, authors: d.authors.size })),
  };
}

export async function fetchCommunityStats(days = 30): Promise<CommunityStats> {
  const [{ getPool, relays }] = await Promise.all([import("./nostr")]);
  const urls = await relays();
  const since = Math.floor(Date.now() / 1000 - days * 86400);
  const pool = getPool();
  const q = (f: Record<string, unknown>) => pool.querySync(urls, { since, limit: 5000, ...f } as never, { maxWait: 6000 }).catch(() => [] as Event[]);
  const parts = await Promise.all([
    q({ kinds: [1, 7], "#t": ["havruta-v1"] }),
    q({ kinds: [30078], "#k": ["open-group"] }),
    q({ kinds: [30078], "#t": ["havruta-share-v1"] }),
  ]);
  return summarise(parts.flat(), days);
}
