/** One WebRTC connection to one other person in the room, and the TURN check. */
import { type ProfileCard } from "../profile";
import { vault } from "../crypto/vault";
import { type PeerView, StudyRoom } from "./rtc";
import { type SignalMsg } from "./signal";

export const GATHER_MS = 1_200, RESEND_OFFER = 10_000, REBUILD_AFTER = 40_000;

export type VideoKind = "camera" | "screen";
/** Mesh rooms send one copy per participant, so video stays light. */
const VIDEO_BITRATE: Record<VideoKind, number> = { camera: 350_000, screen: 700_000 };

export function capBitrate(sender: RTCRtpSender, kind: VideoKind) {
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

export async function iceServers(): Promise<RTCIceServer[]> {
  const servers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
  // A TURN relay helps on networks that block direct connections; its password lives in the encrypted vault.
  let turn: { urls: string; username: string; credential: string } | null = null;
  try { turn = JSON.parse((await vault.get("turn")) ?? "null"); } catch { turn = null; }
  if (turn?.urls) servers.push({ urls: turn.urls.split(/[\s,]+/).filter(Boolean), username: turn.username, credential: turn.credential });
  return servers;
}

export const sidOf = (d: RTCSessionDescriptionInit) => /^o=\S+ (\d+)/m.exec(d.sdp ?? "")?.[1] ?? "";

export class PeerConn {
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
