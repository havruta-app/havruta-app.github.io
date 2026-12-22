/** Retry timing for the outbox: doubling waits with jitter, so many devices coming back online don't retry in step. */
export const BASE_MS = 5_000;
export const MAX_MS = 30 * 60_000;
export const MAX_ATTEMPTS = 10;

/** Wait before the next try, after `attempts` failures (1 = first failure). `rand` in [0, 1). */
export function backoffMs(attempts: number, rand = Math.random()): number {
  const cap = Math.min(MAX_MS, BASE_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(cap / 2 + (cap / 2) * Math.min(Math.max(rand, 0), 0.999999));
}

export type OutboxState = "waiting" | "retrying" | "failed";
export function outboxState(item: { attempts: number; nextAt?: number }, now: number): OutboxState {
  if (item.attempts >= MAX_ATTEMPTS) return "failed";
  return item.attempts > 0 && (item.nextAt ?? 0) > now ? "retrying" : "waiting";
}

/** What a queued item is, for people: read from the Nostr event's kind and tags. */
export function describeItem(item: { kind: string; payload: unknown }): string {
  if (item.kind !== "nostr-publish") return item.kind;
  const ev = item.payload as { kind?: number; tags?: string[][] };
  const tag = (k: string) => ev.tags?.find((t) => t[0] === k)?.[1];
  if (ev.kind === 7) return "reaction";
  if (ev.kind === 1059) return "report";
  if (ev.kind === 30078) return "moderation";
  if (tag("k") === "kanban" || tag("k") === "partner") return "kanban";
  if (tag("k") === "poll-vote") return "vote";
  if (ev.kind === 1) return tag("g") ? "groupPost" : "post";
  return "other";
}
