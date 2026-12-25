/**
 * The live queue and the pulse while they run. They live here and not in the screen, so the teacher can go into the
 * room, or anywhere in Havruta, and students are still answered. Closing the page (or a refresh, until the tool is
 * opened again) stops them: this page is the "server". The state is in sessionStorage; students' names stay here.
 */
import { useEffect, useState } from "react";
import { isDemo } from "../demo/mode";
import { setOpenQueue } from "./liveFlag";
import { openChannel, type Channel, type LiveSecret, type LiveType } from "./live";

export type Live<S> = { secret: LiveSecret; state: S };
export interface Rules<S> { onMsg: (s: S, m: Record<string, unknown>, pk: string, now: number) => S; view: (s: S) => object; finish: (s: S) => S }

const all = new Map<string, Session<{ ended: boolean }>>();
const watchers = new Set<() => void>();

class Session<S extends { ended: boolean }> {
  live: Live<S> | null = null;
  ok: boolean | null = null;
  private ch: Channel | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private beat?: ReturnType<typeof setInterval>;
  private last = 0;
  private running = "";

  constructor(private key: string, readonly courseId: string, readonly type: LiveType, private rules: Rules<S>) {
    try { this.live = JSON.parse(sessionStorage.getItem(key) ?? "null") as Live<S> | null; } catch { /* starts empty */ }
    this.run();
  }
  put(l: Live<S> | null) {
    this.live = l;
    try { if (l) sessionStorage.setItem(this.key, JSON.stringify(l)); else sessionStorage.removeItem(this.key); } catch { /* private mode: lives in memory */ }
    this.run(); this.tell();
  }
  private tell() {
    const q = openSessions().find((s) => s.type === "queue"); setOpenQueue(q?.courseId ?? null);
    for (const f of watchers) f();
  }
  private async send() {
    clearTimeout(this.timer); this.timer = undefined; this.last = Date.now();
    if (!this.live || !this.ch) return;
    this.ok = await this.ch.send({ ...this.rules.view(this.live.state), n: Date.now() }).catch(() => false);
    this.tell();
  }
  /** Several joins at once go out as one message: relays limit how often one key may write. */
  private soon() { this.timer ??= setTimeout(() => void this.send(), Math.max(250, 1500 - (Date.now() - this.last))); }
  change = (fn: (s: S) => S) => {
    if (!this.live) return;
    const state = fn(this.live.state);
    if (state !== this.live.state) { this.put({ ...this.live, state }); this.soon(); }
  };
  /** Connects for the session there is, and only once for each. */
  private run() {
    const id = this.live?.secret.id ?? "";
    if (id === this.running) return;
    clearInterval(this.beat); clearTimeout(this.timer); this.timer = undefined; this.ch?.close(); this.ch = null; this.ok = null;
    this.running = id;
    if (!id) return;
    const { secret } = this.live!;
    void openChannel(secret, secret.sk, (m, pk) => {
      if (this.running !== id) return;
      if (m.t !== "hello") this.change((s) => this.rules.onMsg(s, m, pk, Date.now()));
      this.soon(); // also after a repeat: the student missed the last answer
    }).then((c) => { if (this.running !== id) c.close(); else { this.ch = c; void this.send(); } }, () => { this.ok = false; this.tell(); });
    this.beat = setInterval(() => void this.send(), 25_000);
  }
  async end() { if (!this.live) return; this.put({ ...this.live, state: this.rules.finish(this.live.state) }); await this.send(); }
}

export function liveSession<S extends { ended: boolean }>(courseId: string, type: LiveType, rules: Rules<S>): Session<S> {
  const key = `havruta.live.${isDemo() ? "demo." : ""}${type}.${courseId}`;
  let s = all.get(key) as unknown as Session<S> | undefined;
  if (!s) all.set(key, (s = new Session(key, courseId, type, rules)) as unknown as Session<{ ended: boolean }>);
  return s;
}
/** Sessions open right now, for the reminder shown on other screens. */
export const openSessions = () => [...all.values()].filter((s) => s.live && !s.live.state.ended);
export function useLiveSessions() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); watchers.add(f); return () => { watchers.delete(f); }; }, []);
}
