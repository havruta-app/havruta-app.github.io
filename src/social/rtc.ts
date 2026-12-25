/**
 * Live study rooms: a WebRTC mesh between members of one study group.
 * Signaling travels as ephemeral Nostr events whose content is encrypted with the group key,
 * so only people holding the invite link can find or join the room. Media and data go
 * peer to peer (DTLS-SRTP); nothing passes through a Havruta server.
 * Where the network blocks a direct connection, everything but sound and picture (board, timer, notes, chat) goes through
 * the relays instead, encrypted with the group key like the signaling.
 */
import { byPerson, Sessions } from "./presence";
import { chunks, cleanLines, keptLines, mergeChat, type Line, type Talk } from "./roomTalk";
import { cleanCard, type ProfileCard } from "../profile";
import { SimplePool, finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from "nostr-tools";
import { liveQuery } from "dexie";
import { db, type Group } from "../db/db";
import { checkClock, realNow, realSec } from "../lib/clock";
import { edit, emptyDoc, merge, sanitizeDoc, toText, type BlockDoc } from "./blockdoc";
import { cleanStroke, type Stroke } from "./board";
import { authorColor, cleanEl, clearCanvas, emptyCanvas, fromStroke, mergeCanvas, remove, snapshotParts, upsert, type Canvas, type El } from "./canvas";
import { vault } from "../crypto/vault";
import { sha256Hex } from "../crypto/hash";
import { decryptForGroup, encryptForGroup, relays } from "./nostr";
import { track } from "../usageLazy";
import { deflate, inflate } from "../share/codec";

const SIGNAL_KIND = 25050; // ephemeral range: relays forward it but do not store it
const HELLO_EVERY = 8_000;
const PEER_TIMEOUT = 25_000;
const MAX_AGE = 60_000;
const ECHO_TIMEOUT = 20_000;
/** No direct connection by then: use the relays until there is one. */
const RELAY_AFTER = 4_000;
const RELAY_FLUSH = 1_000;
const GATHER_MS = 1_200, RESEND_OFFER = 10_000, REBUILD_AFTER = 40_000;
/** Characters of one relayed message: before compressing, and after. Common relays refuse more than 64 KB, and encryption adds a third. */
const PART = 48_000, MAX_RELAYED = 40_000;
export const FOCUS_MIN = 25;
export const BREAK_MIN = 5;
export const MESH_LIMIT = 6;

// ---------- signaling ----------

export type SignalMsg =
  | { type: "hello"; from: string; name: string; ts: number; /** see presence.ts */ dev?: string; who?: string; since?: number }
  | { type: "bye"; from: string; ts: number }
  | { type: "signal"; from: string; name: string; to: string; ts: number; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null }
  /** Room messages for people without a direct connection to me: deflated JSON of DataMsg[]. */
  | { type: "data"; from: string; name: string; to: string[]; ts: number; z: string };

export interface SignalTransport {
  send(msg: SignalMsg): Promise<void>;
  /** Gets a message ready so that it can go out at once, while the page is closing. */
  ready?(msg: SignalMsg): Promise<() => void>;
  /** Returns an unsubscribe function. */
  listen(onMsg: (m: SignalMsg) => void, /** the connections were replaced: something may have been missed */ onRenew?: (/** the group has a new key: everyone in the room meets again with it */ newKey?: boolean) => void): () => void;
}

export async function roomTag(groupId: string) { return (await sha256Hex(`havruta-rtc:${groupId}`)).slice(0, 32); }

/**
 * Signaling over public Nostr relays. A throwaway key signs the events, so presence is not tied to the user's feed identity.
 * It has its own connections: a phone that went to another app comes back with dead ones that still look open, and then
 * hears nobody. So they are replaced on return, when the network changes, and when my own messages stop coming back.
 */
export async function nostrTransport(group: Group): Promise<SignalTransport> {
  const tag = await roomTag(group.id);
  const sk = generateSecretKey(), mine = getPublicKey(sk);
  const urls = await relays();
  let pool = new SimplePool(), sentAt = 0, echoAt = 0, openedAt = 0;
  // The key as it is now: it changes when someone is taken out, also while the room is open.
  let key = (await db.groups.get(group.id).catch(() => undefined))?.key ?? group.key;
  /** Relays that asked me to slow down, and until when I leave them alone. */
  const resting = new Map<string, number>();
  return {
    async send(msg) {
      await checkClock();
      const content = await encryptForGroup(key, JSON.stringify(msg));
      const ev = finalizeEvent({ kind: SIGNAL_KIND, created_at: realSec(), tags: [["t", "havruta-rtc"], ["g", tag]], content }, sk);
      sentAt = Date.now();
      const now = Date.now(), free = urls.filter((u) => (resting.get(u) ?? 0) < now), to = free.length ? free : urls;
      await Promise.allSettled(pool.publish(to, ev).map((p, i) => p.catch((e) => { if (/rate-limit|banned/.test(String((e as Error)?.message ?? e))) resting.set(to[i], Date.now() + 120_000); })));
    },
    async ready(msg) {
      const content = await encryptForGroup(key, JSON.stringify(msg));
      return () => {
        const ev = finalizeEvent({ kind: SIGNAL_KIND, created_at: realSec(), tags: [["t", "havruta-rtc"], ["g", tag]], content }, sk);
        for (const p of pool.publish(urls, ev)) p.catch(() => {});
      };
    },
    listen(onMsg, onRenew) {
      const seen = new Set<string>();
      let sub: { close(): void } | undefined, hiddenAt = 0;
      const open = () => {
        let live = false; // events after the stored ones are happening now, whatever the sender's clock says
        openedAt = Date.now();
        sub = pool.subscribeMany(urls, { kinds: [SIGNAL_KIND], "#g": [tag], limit: 20 }, {
          onevent: async (ev: Event) => {
            if (seen.has(ev.id) || !verifyEvent(ev)) return;
            seen.add(ev.id);
            if (ev.pubkey === mine) { echoAt = Date.now(); return; }
            if (!live && realNow() / 1000 - ev.created_at > MAX_AGE / 1000) return;
            try { onMsg(JSON.parse(await decryptForGroup(key, ev.content))); } catch { /* not for this group */ }
          },
          oneose: () => { live = true; },
        });
      };
      const renew = () => { sub?.close(); pool.destroy(); pool = new SimplePool(); open(); onRenew?.(); };
      const onVisible = () => { if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 3000) { hiddenAt = 0; renew(); } };
      const dog = setInterval(() => { if (sentAt > echoAt && Date.now() - Math.max(echoAt, openedAt) > ECHO_TIMEOUT) renew(); }, 5000);
      open();
      const keyWatch = liveQuery(() => db.groups.get(group.id)).subscribe({ next: (g) => { if (g?.key && g.key !== key) { key = g.key; onRenew?.(true); } }, error: () => {} });
      if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
      globalThis.addEventListener?.("online", renew);
      return () => {
        clearInterval(dog); keyWatch.unsubscribe(); sub?.close();
        if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
        globalThis.removeEventListener?.("online", renew);
        const old = pool; setTimeout(() => old.destroy(), 3000); // let a last "bye" out
      };
    },
  };
}

/** Who is in the room right now, without joining it. */
export async function watchPresence(group: Group, onCount: (names: string[]) => void): Promise<() => void> {
  const t = await nostrTransport(group);
  const seen = new Map<string, { id: string; name: string; at: number; who?: string }>(), sessions = new Sessions();
  const report = () => {
    const now = Date.now();
    for (const [id, p] of seen) if (now - p.at > PEER_TIMEOUT) seen.delete(id);
    onCount(byPerson([...seen.values()]).others.map((p) => p.sessions[0].name));
  };
  const stop = t.listen((m) => {
    if (sessions.late(m)) return;
    if (m.type === "hello") {
      const { ok, replaced } = sessions.hello(m);
      for (const id of replaced) seen.delete(id);
      if (ok) seen.set(m.from, { id: m.from, name: m.name, at: Date.now(), who: sessions.who(m.from) });
    }
    if (m.type === "bye") { sessions.end(m.from, m.ts); seen.delete(m.from); }
    report();
  });
  const timer = setInterval(report, 5_000);
  return () => { stop(); clearInterval(timer); };
}

// ---------- room state shared over data channels ----------

export interface TimerState { phase: "focus" | "break"; running: boolean; /** ms left, when paused */ remainingMs: number; /** local clock, when running */ endsAt: number; ts: number }
export interface NotesState { text: string; ts: number; by: string }
export interface ChatLine { id: string; from: string; name: string; text: string; ts: number; mine: boolean }

type DataMsg =
  | { t: "state"; notes: NotesState; timer: WireTimer; doc?: BlockDoc }
  /** Through the relays only: please send me everything the room has. */
  | { t: "sync" }
  | { t: "chat"; id: string; name: string; text: string; ts: number }
  /** Chat from before the other side came in. */
  | { t: "chatlog"; lines: Line[] }
  /** `doc` is the per-line merge state; `notes` keeps whole text for peers on an older version. */
  | { t: "notes"; notes: NotesState; doc?: BlockDoc }
  | { t: "timer"; timer: WireTimer }
  | { t: "muteAll"; by: string; ts: number }
  /** The photo and status of someone who chose to show them in rooms. */
  | { t: "card"; card: ProfileCard }
  /** I started (on) or stopped presenting my screen. Only one presenter at a time: the newest wins. */
  | { t: "present"; on: boolean; ts: number }
  | { t: "wb"; add?: Stroke; undo?: string; clear?: number }
  | { t: "wbsnap"; strokes: Stroke[]; clearedAt: number; removed: string[] }
  /** Infinite board: new or changed elements, deletes as [id, time], or a clear. */
  | { t: "wb2"; up?: El[]; del?: [string, number][]; clear?: number }
  | { t: "wb2snap"; els?: El[]; clearedAt?: number; dead?: [string, number][] }
  /** Where my pointer is on the board (world coordinates), or that it left. */
  | { t: "cur"; x?: number; y?: number; off?: boolean; /** their author key, so pointer and drawing share a color */ k?: string };

export interface BoardCursor { x: number; y: number; name: string; color: string; at: number }

/** Timers cross the wire as "ms left" so clock differences between devices do not matter. */
interface WireTimer { phase: "focus" | "break"; running: boolean; leftMs: number; ts: number }

const toWire = (s: TimerState): WireTimer => ({ phase: s.phase, running: s.running, leftMs: timeLeft(s), ts: s.ts });
const fromWire = (w: WireTimer): TimerState => ({ phase: w.phase, running: w.running, remainingMs: w.leftMs, endsAt: w.running ? Date.now() + w.leftMs : 0, ts: w.ts });
export const timeLeft = (s: TimerState) => Math.max(0, s.running ? s.endsAt - Date.now() : s.remainingMs);
export const freshTimer = (phase: "focus" | "break" = "focus", ts = 0): TimerState => ({ phase, running: false, remainingMs: (phase === "focus" ? FOCUS_MIN : BREAK_MIN) * 60_000, endsAt: 0, ts });

export interface PeerView { id: string; name: string; who?: string; card?: ProfileCard; /** relay: no direct connection, so everything but sound and picture goes through the message relays */ status: "connecting" | "connected" | "failed" | "relay"; stream?: MediaStream; /** sending live video now */ video: boolean; /** direct, or relayed through TURN */ path?: "p2p" | "turn" }

export type VideoKind = "camera" | "screen";
/** Mesh rooms send one copy per participant, so video stays light. */
const VIDEO_BITRATE: Record<VideoKind, number> = { camera: 350_000, screen: 700_000 };

function capBitrate(sender: RTCRtpSender, kind: VideoKind) {
  const p = sender.getParameters();
  if (!p.encodings?.length) return false;
  p.encodings[0].maxBitrate = VIDEO_BITRATE[kind];
  void sender.setParameters(p).catch(() => {});
  return true;
}

/** Kind of the selected ICE candidate pair: relay means the media goes through the TURN server. */
export function pathFromStats(stats: RTCStatsReport): "p2p" | "turn" | undefined {
  let pairId: string | undefined;
  stats.forEach((r) => { if (r.type === "transport" && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId; });
  let pair: { localCandidateId?: string; remoteCandidateId?: string } | undefined;
  stats.forEach((r) => { if (r.type === "candidate-pair" && (r.id === pairId || (!pairId && r.state === "succeeded" && r.nominated))) pair = r; });
  if (!pair) return undefined;
  let relay = false;
  stats.forEach((r) => { if ((r.id === pair!.localCandidateId || r.id === pair!.remoteCandidateId) && r.candidateType === "relay") relay = true; });
  return relay ? "turn" : "p2p";
}

/**
 * Checks a TURN server from this browser: gathers candidates with relay-only policy and reports
 * whether a relay candidate came back before the timeout. Nothing is sent to any other participant.
 */
export async function testTurn(turn: { urls: string; username: string; credential: string }, timeoutMs = 8000): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t0 = performance.now();
  let pc: RTCPeerConnection | undefined;
  try {
    pc = new RTCPeerConnection({ iceServers: [{ urls: turn.urls.split(/[\s,]+/).filter(Boolean), username: turn.username, credential: turn.credential }], iceTransportPolicy: "relay" });
    pc.createDataChannel("turn-test");
    const got = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      pc!.onicecandidate = ({ candidate }) => {
        if (candidate && / typ relay /.test(candidate.candidate)) { clearTimeout(timer); resolve(true); }
        if (!candidate) { clearTimeout(timer); resolve(false); }
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    const ok = await got;
    return { ok, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: e instanceof Error ? e.name : String(e) };
  } finally { pc?.close(); }
}

async function iceServers(): Promise<RTCIceServer[]> {
  const servers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
  // A TURN relay helps on networks that block direct connections; its password lives in the encrypted vault.
  let turn: { urls: string; username: string; credential: string } | null = null;
  try { turn = JSON.parse((await vault.get("turn")) ?? "null"); } catch { turn = null; }
  if (turn?.urls) servers.push({ urls: turn.urls.split(/[\s,]+/).filter(Boolean), username: turn.username, credential: turn.credential });
  return servers;
}

const sidOf = (d: RTCSessionDescriptionInit) => /^o=\S+ (\d+)/m.exec(d.sdp ?? "")?.[1] ?? "";

class PeerConn {
  pc: RTCPeerConnection;
  dc?: RTCDataChannel;
  stream?: MediaStream;
  status: "connecting" | "connected" | "failed" = "connecting";
  /** Using the message relays instead of a direct connection. */
  relay = false;
  /** Their room state reached me since I turned to the relays. */
  synced = false;
  answeredAt = 0;
  readonly born = Date.now();
  tries = 0;
  offeredAt = 0;
  /** Which connection of theirs I am talking to; a new number means they started over. */
  remoteSid = "";
  private waiting: (RTCIceCandidateInit | null)[] = [];
  private line: Promise<unknown> = Promise.resolve();
  get direct() { return this.dc?.readyState === "open" && this.pc.connectionState !== "failed"; }
  /** Open and answering. In between (a phone changing networks), what I send goes both ways; receiving twice does no harm. */
  get sure() { return this.direct && this.pc.connectionState !== "disconnected"; }
  path: PeerView["path"];
  async readPath() { try { this.path = pathFromStats(await this.pc.getStats()); } catch { /* stats unsupported */ } }
  lastSeen = Date.now();
  private makingOffer = false;
  private ignoreOffer = false;
  readonly polite: boolean;
  card?: ProfileCard;

  constructor(private room: StudyRoom, public id: string, public name: string, ice: RTCIceServer[]) {
    this.polite = room.me.id > id; // perfect negotiation: one side yields on offer collisions
    this.pc = new RTCPeerConnection({ iceServers: ice });
    this.pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await this.pc.setLocalDescription();
        await this.gathered();
        if (this.pc.localDescription?.type === "offer") await this.sendOffer();
      } catch (e) { console.warn("negotiation", e); } finally { this.makingOffer = false; }
    };
    // Routes found in the first second travel inside the description: relays limit how many messages one may send, and may reorder them.
    this.pc.onicecandidate = ({ candidate }) => { if (candidate && !this.holding) void room.signal({ to: id, candidate: candidate.toJSON() }); };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      this.status = s === "connected" ? "connected" : s === "failed" ? "failed" : this.status;
      if (s === "connected") { room.capVideo(this); void this.readPath().then(() => room.emit()); }
      if (s === "failed") { this.pc.restartIce(); room.watchDirect(this, 0); }
      // A short drop (Wi-Fi to mobile data, for example): give it a moment, then ask for new routes.
      if (s === "disconnected") setTimeout(() => { if (this.pc.connectionState === "disconnected") this.pc.restartIce(); }, 4000);
      room.emit();
    };
    this.pc.ontrack = ({ track, streams }) => {
      const s = streams[0] ?? this.stream ?? new MediaStream();
      if (!s.getTracks().includes(track)) s.addTrack(track);
      this.stream = s;
      s.onremovetrack = () => room.emit();
      track.onmute = track.onunmute = track.onended = () => room.emit();
      room.emit();
    };
    this.pc.ondatachannel = ({ channel }) => this.useChannel(channel);
    for (const track of room.outStream.getTracks()) this.pc.addTrack(track, room.outStream);
    if (!this.polite) this.useChannel(this.pc.createDataChannel("room"));
  }

  private holding = false;
  private async gathered() {
    if (this.pc.iceGatheringState === "complete") return;
    this.holding = true;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, GATHER_MS);
      this.pc.addEventListener("icegatheringstatechange", () => { if (this.pc.iceGatheringState === "complete") { clearTimeout(timer); done(); } });
    });
    this.holding = false;
  }
  sendOffer() { this.offeredAt = Date.now(); return this.room.signal({ to: this.id, description: this.pc.localDescription!.toJSON() }); }

  private useChannel(dc: RTCDataChannel) {
    this.dc = dc;
    dc.onopen = () => { this.relay = false; this.tries = 0; this.room.greet(this); this.room.emit(); };
    dc.onmessage = (e) => { try { this.room.onData(this, JSON.parse(e.data)); } catch { /* ignore malformed */ } };
    dc.onclose = () => { this.room.watchDirect(this); this.room.emit(); };
  }

  /** One at a time and in order: an answer must not overtake the offer it belongs to. */
  onSignal(m: Extract<SignalMsg, { type: "signal" }>) { return (this.line = this.line.then(() => this.take(m))); }
  private async take(m: Extract<SignalMsg, { type: "signal" }>) {
    if (this.pc.signalingState === "closed") return;
    try {
      if (m.description) {
        const collision = m.description.type === "offer" && (this.makingOffer || this.pc.signalingState !== "stable");
        this.ignoreOffer = !this.polite && collision;
        if (this.ignoreOffer) return;
        if (m.description.type === "answer" && this.pc.signalingState !== "have-local-offer") return; // a second copy
        await this.pc.setRemoteDescription(m.description);
        this.remoteSid = sidOf(m.description) || this.remoteSid;
        for (const c of this.waiting.splice(0)) await this.pc.addIceCandidate(c ?? undefined).catch(() => {});
        if (m.description.type === "offer") {
          await this.pc.setLocalDescription();
          await this.gathered();
          await this.room.signal({ to: this.id, description: this.pc.localDescription!.toJSON() });
        }
      } else if (m.candidate !== undefined) {
        if (!this.pc.remoteDescription) { if (this.waiting.length < 100) this.waiting.push(m.candidate); return; }
        try { await this.pc.addIceCandidate(m.candidate ?? undefined); } catch (e) { if (!this.ignoreOffer) throw e; }
      }
    } catch (e) { console.warn("signal", e); }
  }

  close() { this.dc?.close(); this.pc.close(); }
}

export class StudyRoom {
  /** Set before starting, only when the student chose to show it. */
  card?: ProfileCard;
  readonly me = { id: crypto.randomUUID(), name: "", since: Date.now() };
  /** This browser, inside this group (presence.ts). */
  device?: string;
  private sessions = new Sessions();
  private sayBye?: () => void;
  peers = new Map<string, PeerConn>();
  chat: ChatLine[] = [];
  /** Counts what I wrote myself (notes and chat), for roomTalk.ts. */
  wrote = 0;
  notes: NotesState = { text: "", ts: 0, by: "" };
  /** Shared notes merged per line, so two people editing different lines do not overwrite each other. */
  doc: BlockDoc = emptyDoc();
  timer: TimerState = freshTimer();
  localStream?: MediaStream;
  /** Everything I send (microphone, camera or screen), as one stream so peers see one participant. */
  readonly outStream = new MediaStream();
  videoTrack?: MediaStreamTrack;
  videoKind?: VideoKind;
  muted = false;
  /** Hear the room at all (off until the user listens or joins voice). */
  listening = false;
  /** Peers I silenced for myself only. */
  mutedPeers = new Set<string>();
  /** Set when someone asked everyone to mute; the UI shows who, once. */
  mutedBy: { name: string; ts: number } | null = null;
  /** Who is presenting a screen now (me included), shown large to everyone. */
  presenter: { id: string; name: string; ts: number } | null = null;
  /** Set when someone else started presenting and my screen share stopped because of it. */
  screenTakenBy: string | null = null;
  board: Canvas = emptyCanvas();
  /** Other people's pointers on the board. Changes here notify board listeners only, not the whole room. */
  cursors = new Map<string, BoardCursor>();
  private boardListeners = new Set<() => void>();
  private listeners = new Set<() => void>();
  private stop?: () => void;
  private tick?: ReturnType<typeof setInterval>;
  private ice: RTCIceServer[] = [];

  constructor(private transport: SignalTransport, name: string) { this.me.name = name; }

  async start() {
    this.ice = await iceServers();
    this.stop = this.transport.listen((m) => this.onSignal(m), (newKey) => { if (newKey) { for (const id of [...this.peers.keys()]) this.drop(id); this.emit(); } void this.hello(); for (const p of this.peers.values()) if (p.relay) this.askSync(p); });
    await this.hello();
    this.tick = setInterval(() => { void this.hello(); this.prune(); }, HELLO_EVERY);
    addEventListener("online", this.onNetChange);
    addEventListener("pagehide", this.onHide); addEventListener("pageshow", this.onShow);
    (navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener?.("change", this.onNetChange);
  }

  /** The page is closing or being refreshed: say so, or everyone keeps seeing me for half a minute. */
  private onHide = () => { this.sayBye?.(); };
  private onShow = (e: PageTransitionEvent) => { if (e.persisted) void this.hello(); };

  /** The device changed networks: ask every connection for fresh routes. */
  private onNetChange = () => { for (const p of this.peers.values()) { try { p.pc.restartIce(); } catch { /* closed */ } } };

  /** First message on a new data channel: what a late joiner needs to catch up. */
  private stateMsg(): DataMsg { return { t: "state", notes: this.notes, timer: toWire(this.timer), doc: this.doc }; }
  private hasBoard() { return !!(Object.keys(this.board.els).length || this.board.clearedAt || Object.keys(this.board.dead).length); }
  private chatMsgs(): DataMsg[] { return chunks(keptLines(this.chat)).map((lines) => ({ t: "chatlog", lines })); }
  /** Notes and chat from before, from this device, the relays or someone in the room. */
  addTalk(x: Talk) {
    const doc = x.doc ? sanitizeDoc(x.doc) : null;
    if (doc) {
      this.doc = merge(this.doc, doc);
      const ts = typeof x.ts === "number" ? x.ts : 0, newer = ts > this.notes.ts;
      this.notes = { text: toText(this.doc), ts: Math.max(this.notes.ts, ts), by: newer && typeof x.by === "string" ? x.by.slice(0, 60) : this.notes.by };
    }
    this.chat = mergeChat(this.chat, cleanLines(x.chat));
    this.emit();
  }
  greet(p: PeerConn) {
    this.sendTo(p, this.stateMsg());
    for (const m of this.chatMsgs()) this.sendTo(p, m);
    if (this.card) this.sendTo(p, { t: "card", card: this.card });
    if (this.presenter?.id === this.me.id) this.sendTo(p, { t: "present", on: true, ts: this.presenter.ts });
    if (this.hasBoard()) {
      // In parts, so no single message gets too big for a data channel.
      for (const part of snapshotParts(this.board)) this.sendTo(p, { t: "wb2snap", ...(part as { els: El[] }) });
    }
  }

  private left = false;
  async leave() {
    clearInterval(this.tick);
    if (this.outTimer) { clearTimeout(this.outTimer); this.flush(); }
    removeEventListener("online", this.onNetChange);
    removeEventListener("pagehide", this.onHide); removeEventListener("pageshow", this.onShow);
    (navigator as Navigator & { connection?: EventTarget }).connection?.removeEventListener?.("change", this.onNetChange);
    if (this.presenter?.id === this.me.id) this.broadcast({ t: "present", on: false, ts: Date.now() });
    this.left = true; // nothing after the goodbye, or others would see me again
    await this.transport.send({ type: "bye", from: this.me.id, ts: Date.now() }).catch(() => {});
    this.stop?.();
    for (const p of this.peers.values()) p.close();
    this.peers.clear();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = undefined;
    this.videoTrack?.stop();
    this.videoTrack = undefined;
    this.emit();
  }

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  emit() { for (const fn of this.listeners) fn(); }

  view(): PeerView[] {
    return [...this.peers.values()].map((p) => ({
      id: p.id, name: p.name, who: this.sessions.who(p.id), card: p.card,
      // Through the relays, once they answered: until then it may be someone who is already gone.
      status: p.relay ? (p.synced ? "relay" : "connecting") : p.status, stream: p.stream, path: p.path,
      video: !!p.stream?.getVideoTracks().some((t) => t.readyState === "live" && !t.muted),
    }));
  }

  private hello() {
    if (this.left) return Promise.resolve();
    void this.transport.ready?.({ type: "bye", from: this.me.id, ts: Date.now() }).then((f) => { this.sayBye = f; }, () => {});
    return this.transport.send({ type: "hello", from: this.me.id, name: this.me.name, ts: Date.now(), dev: this.device, who: this.authorKey || undefined, since: this.me.since }).catch(() => {});
  }
  /** The people here, me first: one entry for each person, whatever number of devices they came in with. */
  people() { return byPerson(this.view(), this.authorKey || undefined); }

  signal(part: { to: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null }) {
    if (this.left) return Promise.resolve();
    return this.transport.send({ type: "signal", from: this.me.id, name: this.me.name, ts: Date.now(), ...part });
  }

  private peer(id: string, name: string) {
    let p = this.peers.get(id);
    if (!p) {
      p = new PeerConn(this, id, name.slice(0, 60) || "?", this.ice);
      this.peers.set(id, p);
      this.watchDirect(p);
      void this.hello(); // let the newcomer see us without waiting for the next round
      this.emit();
    }
    p.lastSeen = Date.now();
    return p;
  }

  private onSignal(m: SignalMsg) {
    if (this.left || !m || m.from === this.me.id) return;
    if (this.sessions.late(m)) return;
    if (m.type === "hello") {
      if (m.dev && m.dev === this.device && m.ts <= this.me.since) return; // me, before I came in again
      const { ok, replaced } = this.sessions.hello(m);
      for (const id of replaced) this.drop(id);
      if (ok) this.peer(m.from, m.name);
    }
    else if (m.type === "bye") { this.sessions.end(m.from, m.ts); this.drop(m.from); }
    else if (m.type === "signal" && m.to === this.me.id) {
      let p = this.peer(m.from, m.name);
      const sid = m.description ? sidOf(m.description) : "";
      if (sid && p.remoteSid && sid !== p.remoteSid) { // they started a new connection: the old one is no use
        p = this.rebuild(p);
        if (m.description!.type === "answer") return;
      }
      if (sid) p.remoteSid = sid;
      void p.onSignal(m);
    } else if (m.type === "data" && Array.isArray(m.to) && m.to.includes(this.me.id) && typeof m.z === "string") void this.onRelayed(m);
  }

  /** A fresh connection to the same person. */
  private rebuild(old: PeerConn) {
    old.close();
    const p = new PeerConn(this, old.id, old.name, this.ice);
    Object.assign(p, { card: old.card, relay: old.relay, synced: old.synced, lastSeen: old.lastSeen, tries: old.tries + 1 });
    this.peers.set(p.id, p);
    this.watchDirect(p);
    this.emit();
    return p;
  }

  // ---------- without a direct connection: through the relays ----------
  watchDirect(p: PeerConn, after = RELAY_AFTER) {
    setTimeout(() => {
      if (this.peers.get(p.id) !== p || p.direct || p.relay) return;
      p.relay = true; p.synced = false;
      this.askSync(p);
      this.emit();
    }, after);
  }
  private askSync(p: PeerConn) { this.relayTo([p.id], [{ t: "sync" }]); }
  private relayTo(to: string[], msgs: DataMsg[]) {
    void deflate(JSON.stringify(msgs)).then((z) => {
      if (z.length > MAX_RELAYED) return; // a picture on the board: only over a direct connection
      return this.transport.send({ type: "data", from: this.me.id, name: this.me.name, to, ts: Date.now(), z });
    }).catch(() => {});
  }
  private out: DataMsg[] = [];
  private outTimer?: ReturnType<typeof setTimeout>;
  /** Gathers a second of changes into one message. Later timers and notes replace earlier ones; the board merges in any order. */
  private queue(msg: DataMsg) {
    if (msg.t === "cur" || msg.t === "present") return;
    if (msg.t === "timer" || msg.t === "notes") this.out = this.out.filter((m) => m.t !== msg.t);
    if (msg.t === "wb2" && msg.up) { const ids = new Set(msg.up.map((e) => e.id)); this.out = this.out.map((m) => (m.t === "wb2" && m.up ? { ...m, up: m.up.filter((e) => !ids.has(e.id)) } : m)); }
    this.out.push(msg);
    this.outTimer ??= setTimeout(() => this.flush(), RELAY_FLUSH);
  }
  private flush() {
    this.outTimer = undefined;
    const to = [...this.peers.values()].filter((p) => !p.sure).map((p) => p.id), all = this.out.splice(0);
    if (!to.length) return;
    let part: DataMsg[] = [], size = 0;
    for (const m of all) {
      const n = JSON.stringify(m).length;
      if (part.length && size + n > PART) { this.relayTo(to, part); part = []; size = 0; }
      part.push(m); size += n;
    }
    if (part.length) this.relayTo(to, part);
  }
  private async onRelayed(m: Extract<SignalMsg, { type: "data" }>) {
    let msgs: unknown;
    try { msgs = JSON.parse(await inflate(m.z, 2_000_000)); } catch { return; }
    if (!Array.isArray(msgs)) return;
    const p = this.peer(m.from, m.name);
    for (const d of msgs.slice(0, 500) as DataMsg[]) {
      if (d?.t === "sync") {
        if (Date.now() - p.answeredAt < 3000) continue;
        p.answeredAt = Date.now();
        this.relayTo([p.id], [this.stateMsg(), ...(this.card ? [{ t: "card", card: this.card } as const] : [])]);
        for (const m of this.chatMsgs()) this.relayTo([p.id], [m]);
        if (this.hasBoard()) for (const part of snapshotParts({ ...this.board, els: Object.fromEntries(Object.entries(this.board.els).filter(([, e]) => e.kind !== "image")) }, PART)) this.relayTo([p.id], [{ t: "wb2snap", ...(part as { els: El[] }) }]);
      } else if (d && d.t !== "cur" && d.t !== "present") {
        if (d.t === "state" && !p.synced) { p.synced = true; this.emit(); }
        try { this.onData(p, d); } catch { /* ignore malformed */ }
      }
    }
  }

  private drop(id: string) {
    if (this.presenter?.id === id) this.presenter = null;
    this.peers.get(id)?.close();
    if (this.peers.delete(id)) this.emit();
  }

  private prune() {
    const now = Date.now();
    for (const p of this.peers.values()) {
      if (p.direct) { // a channel still open to someone who has gone silent for good is of no use
        if (!p.sure && now - p.lastSeen > PEER_TIMEOUT) this.drop(p.id);
        continue;
      }
      if (now - p.lastSeen > PEER_TIMEOUT) { this.drop(p.id); continue; }
      if (p.relay && !p.synced) this.askSync(p);
      if (p.polite) continue; // the other side starts, and starts over
      if (now - p.born > REBUILD_AFTER * Math.min(8, 2 ** p.tries)) this.rebuild(p);
      else if (p.pc.signalingState === "have-local-offer" && p.offeredAt && now - p.offeredAt > RESEND_OFFER) void p.sendOffer(); // it may have been lost on the way
    }
  }

  sendTo(p: PeerConn, msg: DataMsg) { if (p.dc?.readyState === "open") p.dc.send(JSON.stringify(msg)); }
  private broadcast(msg: DataMsg) {
    let others = false;
    for (const p of this.peers.values()) { if (p.direct) this.sendTo(p, msg); if (!p.sure) others = true; }
    if (others) this.queue(msg);
  }

  onData(p: PeerConn, m: DataMsg) {
    p.lastSeen = Date.now();
    if (m.t === "chat" && typeof m.text === "string") {
      if (!this.chat.some((c) => c.id === m.id)) this.chat = [...this.chat, { id: m.id, from: p.id, name: p.name, text: m.text.slice(0, 2000), ts: m.ts, mine: false }].slice(-300);
    } else if (m.t === "chatlog") {
      this.chat = mergeChat(this.chat, cleanLines(m.lines));
    } else if (m.t === "card") {
      p.card = cleanCard(m.card) ?? undefined;
      this.emit();
    } else if (m.t === "notes" || m.t === "state") {
      const incoming = m.doc ? sanitizeDoc(m.doc) : null;
      if (incoming) {
        this.doc = merge(this.doc, incoming);
        const by = m.notes?.ts > this.notes.ts && typeof m.notes.by === "string" ? m.notes.by.slice(0, 60) : this.notes.by;
        this.notes = { text: toText(this.doc), ts: Math.max(this.notes.ts, m.notes?.ts ?? 0), by };
      } else if (m.notes && typeof m.notes.text === "string" && m.notes.ts > this.notes.ts) {
        // A peer on an older version sends whole text: take it as that peer's edit.
        this.doc = edit(this.doc, m.notes.text.slice(0, 100_000), p.id);
        this.notes = { text: toText(this.doc), ts: m.notes.ts, by: String(m.notes.by ?? "").slice(0, 60) };
      }
      if (m.t === "state" && m.timer && m.timer.ts > this.timer.ts) this.timer = fromWire(m.timer);
    } else if (m.t === "timer" && m.timer && m.timer.ts > this.timer.ts) {
      this.timer = fromWire(m.timer);
    } else if (m.t === "muteAll") {
      // A request, not an order: we mute our own microphone, and the user can unmute.
      if (this.localStream && !this.muted) {
        this.muted = true;
        this.localStream.getAudioTracks().forEach((tr) => (tr.enabled = false));
      }
      this.mutedBy = { name: p.name, ts: Date.now() };
    } else if (m.t === "present" && typeof m.ts === "number") {
      if (m.on && (!this.presenter || m.ts > this.presenter.ts)) {
        if (this.presenter?.id === this.me.id && this.videoKind === "screen") { this.stopVideo(false); this.screenTakenBy = p.name; }
        this.presenter = { id: p.id, name: p.name, ts: m.ts };
      } else if (!m.on && this.presenter?.id === p.id) this.presenter = null;
    } else if (m.t === "wb") {
      // A peer on an older version: strokes on the fixed board.
      if (m.add) { const st = cleanStroke(m.add); if (st) this.board = upsert(this.board, { ...fromStroke(st), by: this.authorOf(p) }); }
      if (typeof m.undo === "string") this.board = remove(this.board, m.undo.slice(0, 64), Number.MAX_SAFE_INTEGER);
      if (typeof m.clear === "number") this.board = clearCanvas(this.board, m.clear);
      this.emitBoard();
    } else if (m.t === "wbsnap") {
      let b = typeof m.clearedAt === "number" ? clearCanvas(this.board, m.clearedAt) : this.board;
      for (const id of (Array.isArray(m.removed) ? m.removed : []).slice(-500)) if (typeof id === "string") b = remove(b, id.slice(0, 64), Number.MAX_SAFE_INTEGER);
      for (const raw of (Array.isArray(m.strokes) ? m.strokes : []).slice(0, 3000)) { const st = cleanStroke(raw); if (st) b = upsert(b, fromStroke(st)); }
      this.board = b;
      this.emitBoard();
    } else if (m.t === "wb2") {
      let b = this.board;
      if (typeof m.clear === "number") b = clearCanvas(b, m.clear);
      for (const d of (Array.isArray(m.del) ? m.del : []).slice(0, 4000)) if (Array.isArray(d) && typeof d[0] === "string" && typeof d[1] === "number") b = remove(b, d[0].slice(0, 64), d[1]);
      for (const raw of (Array.isArray(m.up) ? m.up : []).slice(0, 4000)) {
        const e = cleanEl(raw);
        if (!e) continue;
        // The sender is the one who changed it; a new element sent by someone else is credited to its author only if it is theirs.
        e.ed = p.name.slice(0, 40);
        if (!b.els[e.id] && e.by.id !== p.id && !b.dead[e.id]) e.by = this.authorOf(p);
        b = upsert(b, e);
      }
      this.board = b;
      this.emitBoard();
    } else if (m.t === "wb2snap") {
      this.board = mergeCanvas(this.board, m);
      this.emitBoard();
    } else if (m.t === "cur") {
      if (m.off || typeof m.x !== "number" || typeof m.y !== "number" || !Number.isFinite(m.x) || !Number.isFinite(m.y)) this.cursors.delete(p.id);
      else this.cursors.set(p.id, { x: m.x, y: m.y, name: p.name, color: authorColor(typeof m.k === "string" && m.k ? m.k.slice(0, 40) : p.id), at: Date.now() });
      this.emitBoard();
      return; // pointers move often: do not re-render the whole room
    }
    this.emit();
  }

  // ---------- whiteboard ----------
  /** Who I am on the board. Set to the same value every time I join this group, so a kept board still knows what is mine. */
  authorKey = "";
  get author() { const id = this.authorKey || this.me.id; return { id, name: this.me.name.slice(0, 40), color: authorColor(id) }; }
  private authorOf(p: PeerConn) { return { id: p.id, name: p.name.slice(0, 40), color: authorColor(p.id) }; }
  subscribeBoard(fn: () => void) { this.boardListeners.add(fn); return () => { this.boardListeners.delete(fn); }; }
  /** The board was merged from outside the room: draw it. */
  refreshBoard() { this.emitBoard(); this.emit(); }
  private emitBoard() { for (const fn of this.boardListeners) fn(); }

  /** Add or change elements. Times are pushed past what is there, so my change wins even if my clock is behind. */
  boardUpsert(els: El[]) {
    const now = Date.now(), sent: El[] = [];
    let b = this.board;
    for (const e of els) {
      const cur = b.els[e.id];
      const at = cur ? cur.at : Math.max(e.at, now, b.clearedAt + 1);
      const up = Math.max(now, at, (cur?.up ?? 0) + 1, (b.dead[e.id] ?? 0) + 1);
      const next: El = { ...e, at, up, by: cur?.by ?? e.by, ...(cur || e.by.id !== this.me.id ? { ed: this.me.name.slice(0, 40) } : {}) };
      b = upsert(b, next);
      if (b.els[e.id]?.up === up) sent.push(b.els[e.id]);
    }
    this.board = b;
    for (let i = 0; i < sent.length; i += 200) this.broadcastBoard({ t: "wb2", up: sent.slice(i, i + 200) });
    this.emitBoard(); this.emit();
  }
  boardDelete(ids: string[]) {
    const now = Date.now(), del: [string, number][] = [];
    let b = this.board;
    for (const id of ids) { const ts = Math.max(now, (b.els[id]?.up ?? 0) + 1); b = remove(b, id, ts); del.push([id, ts]); }
    this.board = b;
    if (del.length) this.broadcast({ t: "wb2", del });
    this.emitBoard(); this.emit();
  }
  clearDrawing() { const ts = Date.now(); this.board = clearCanvas(this.board, ts); this.broadcast({ t: "wb2", clear: ts }); this.emitBoard(); this.emit(); }
  sendCursor(x: number | null, y = 0) { this.broadcast(x === null ? { t: "cur", off: true } : { t: "cur", x: Math.round(x), y: Math.round(y), k: this.authorKey }); }
  /** Big elements (images) go one per message. */
  private broadcastBoard(msg: { t: "wb2"; up: El[] }) {
    if (JSON.stringify(msg).length < 200_000) { this.broadcast(msg); return; }
    for (const e of msg.up) this.broadcast({ t: "wb2", up: [e] });
  }

  sendChat(text: string) {
    const line = { id: crypto.randomUUID(), text: text.slice(0, 2000), ts: Date.now() };
    this.chat = [...this.chat, { ...line, from: this.me.id, name: this.me.name, mine: true }].slice(-300);
    this.wrote++;
    this.broadcast({ t: "chat", name: this.me.name, ...line });
    this.emit();
  }

  /**
   * `base` is the notes state when the user started typing. The edit is worked out against it and then merged,
   * so lines that arrived from others meanwhile are kept instead of being read as "deleted by me".
   */
  setNotes(text: string, base: BlockDoc = this.doc) {
    const mine = edit({ ...base, clock: Math.max(base.clock, this.doc.clock) }, text.slice(0, 100_000), this.me.id);
    this.doc = merge(this.doc, mine);
    this.notes = { text: toText(this.doc), ts: Math.max(Date.now(), this.notes.ts + 1), by: this.me.name };
    this.wrote++;
    this.broadcast({ t: "notes", notes: this.notes, doc: this.doc });
    this.emit();
  }

  setTimer(next: Omit<TimerState, "ts">) {
    this.timer = { ...next, ts: Math.max(Date.now(), this.timer.ts + 1) }; // wins also when my clock is behind
    this.broadcast({ t: "timer", timer: toWire(this.timer) });
    this.emit();
  }

  /** Each device flips focus/break on its own when time runs out; all reach the same state. */
  advanceTimerIfDone(): boolean {
    if (!this.timer.running || timeLeft(this.timer) > 0) return false;
    const next = freshTimer(this.timer.phase === "focus" ? "break" : "focus", this.timer.ts);
    this.timer = { ...next, running: true, endsAt: Date.now() + next.remainingMs };
    this.emit();
    return true;
  }

  async joinVoice() {
    if (this.localStream) return;
    track("room-join");
    this.localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    for (const t of this.localStream.getTracks()) {
      this.outStream.addTrack(t);
      for (const p of this.peers.values()) p.pc.addTrack(t, this.outStream);
    }
    this.muted = false;
    this.listening = true; // joining the call means hearing it
    this.emit();
  }

  leaveVoice() {
    if (!this.localStream) return;
    for (const t of this.localStream.getTracks()) {
      for (const p of this.peers.values()) for (const s of p.pc.getSenders()) if (s.track === t) p.pc.removeTrack(s);
      this.outStream.removeTrack(t);
      t.stop();
    }
    this.localStream = undefined;
    this.emit();
  }

  /** Turn on the camera, or switch from screen sharing to it. */
  async startCamera() {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 24 }, facingMode: "user" } });
    this.setVideo(s.getVideoTracks()[0], "camera");
  }

  /** Share a screen or window (computers only). Stopping from the browser's own bar ends it too. */
  async startScreen() {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 10 } }, audio: false });
    const track = s.getVideoTracks()[0];
    track.contentHint = "detail";
    track.onended = () => { if (this.videoTrack === track) this.stopVideo(); };
    this.setVideo(track, "screen");
    this.screenTakenBy = null;
    this.presenter = { id: this.me.id, name: this.me.name, ts: Date.now() };
    this.broadcast({ t: "present", on: true, ts: this.presenter.ts });
    this.emit();
  }

  private setVideo(track: MediaStreamTrack, kind: VideoKind) {
    const old = this.videoTrack;
    this.videoTrack = track;
    this.videoKind = kind;
    if (old) {
      // Swap in place: no renegotiation, peers keep the same video slot.
      for (const p of this.peers.values()) for (const s of p.pc.getSenders()) if (s.track === old) { void s.replaceTrack(track); capBitrate(s, kind); }
      this.outStream.removeTrack(old);
      this.outStream.addTrack(track);
      old.onended = null;
      old.stop();
    } else {
      this.outStream.addTrack(track);
      for (const p of this.peers.values()) p.pc.addTrack(track, this.outStream);
      setTimeout(() => { for (const p of this.peers.values()) this.capVideo(p); }, 1500);
    }
    this.emit();
  }

  /** `announce` false when another presenter took over (they already told everyone). */
  stopVideo(announce = true) {
    const t = this.videoTrack;
    if (!t) return;
    if (this.videoKind === "screen" && this.presenter?.id === this.me.id) {
      if (announce) this.broadcast({ t: "present", on: false, ts: Date.now() });
      this.presenter = null;
    }
    for (const p of this.peers.values()) for (const s of p.pc.getSenders()) if (s.track === t) p.pc.removeTrack(s);
    this.outStream.removeTrack(t);
    t.onended = null;
    t.stop();
    this.videoTrack = undefined;
    this.videoKind = undefined;
    this.emit();
  }

  capVideo(p: PeerConn) {
    if (!this.videoTrack || !this.videoKind) return;
    for (const s of p.pc.getSenders()) if (s.track === this.videoTrack) capBitrate(s, this.videoKind);
  }

  /** Hear or silence the whole room, for me only. */
  toggleListening() { this.listening = !this.listening; this.emit(); }

  /** Silence one participant, for me only. */
  togglePeerMute(id: string) {
    if (this.mutedPeers.has(id)) this.mutedPeers.delete(id); else this.mutedPeers.add(id);
    this.emit();
  }

  /** Ask everyone to mute their microphone (each device mutes itself; they can unmute). */
  muteEveryone() { this.broadcast({ t: "muteAll", by: this.me.name, ts: Date.now() }); }

  toggleMute() {
    this.muted = !this.muted;
    this.localStream?.getAudioTracks().forEach((t) => (t.enabled = !this.muted));
    this.emit();
  }
}
