/**
 * Who is really in the room. Every entry gets a new id, so someone who left and came back, or refreshed, used to
 * show up again and again until the old entries timed out. A session now also says which device and which person it is.
 */
export interface Hello { from: string; ts: number; /** this browser, inside this group only */ dev?: string; /** the person, the same on all their devices */ who?: string; /** when they came in, on their own clock */ since?: number }
interface Session extends Hello { last: number }

const text = (x: unknown) => (typeof x === "string" && x ? x.slice(0, 40) : undefined);

export class Sessions {
  private known = new Map<string, Session>();
  /** Those who left, and the time (their clock) of the last thing they said: anything older arrives late and is ignored. */
  private gone = new Map<string, number>();

  /** A message that was sent before its sender left. */
  late(m: { from: string; ts: number; type?: string }) {
    const g = this.gone.get(m.from);
    // Only a new greeting brings someone back; the rest of what they were in the middle of sending does not.
    if (g !== undefined && (!(m.ts > g) || (m.type && m.type !== "hello"))) return true;
    const s = this.known.get(m.from);
    if (s && m.ts > s.last) s.last = m.ts;
    return false;
  }
  end(id: string, ts = 0) {
    this.gone.set(id, Math.max(ts || 0, this.known.get(id)?.last ?? 0));
    this.known.delete(id);
  }
  /** Someone says hello. `ok: false` = an old session of a device that has come in again; `replaced` = the old ones it takes over. */
  hello(m: Hello): { ok: boolean; replaced: string[] } {
    const dev = text(m.dev), since = Number(m.since) || 0, replaced: string[] = [];
    if (dev && since) {
      for (const s of this.known.values()) {
        if (s.from === m.from || s.dev !== dev) continue;
        // One device, one clock, so the times can be compared.
        if (s.since && m.ts <= s.since) return { ok: false, replaced };
        if (s.last <= since) replaced.push(s.from);
      }
      for (const id of replaced) this.end(id);
    }
    const old = this.known.get(m.from);
    this.known.set(m.from, { from: m.from, ts: m.ts, last: Math.max(m.ts, old?.last ?? 0), dev, who: text(m.who), since });
    return { ok: true, replaced };
  }
  who(id: string) { return this.known.get(id)?.who; }
}

export interface Person<T> { who?: string; sessions: T[] }
/** Sessions by person. Those who did not say who they are (older versions) stay one by one. */
export function byPerson<T extends { id: string; who?: string }>(list: T[], me?: string): { mine: T[]; others: Person<T>[] } {
  const mine: T[] = [], others = new Map<string, Person<T>>();
  for (const x of list) {
    if (x.who && x.who === me) { mine.push(x); continue; }
    const k = x.who ?? `id:${x.id}`, p = others.get(k);
    if (p) p.sessions.push(x); else others.set(k, { who: x.who, sessions: [x] });
  }
  return { mine, others: [...others.values()] };
}

/** A name for this browser that means nothing outside the group. */
export async function deviceKey(groupId: string): Promise<string> {
  const k = "havruta.device";
  let id = "";
  try { id = localStorage.getItem(k) ?? ""; if (!id) localStorage.setItem(k, id = crypto.randomUUID()); } catch { id = crypto.randomUUID(); }
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${groupId}:${id}`));
  return [...new Uint8Array(h).slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
