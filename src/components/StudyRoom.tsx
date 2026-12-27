import { ProfileAvatar } from "./ProfileAvatar";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Group } from "../db/db";
import { getKV } from "../db/db";
import { BREAK_MIN, FOCUS_MIN, MESH_LIMIT, freshTimer, timeLeft, watchPresence, type PeerView, type StudyRoom } from "../social/rtc";
import type { BlockDoc } from "../social/blockdoc";
import { saveToCloud } from "../cloud";
import { Alert, Button, Card, Input, Textarea, errMsg } from "./ui";
import { toast } from "./fx";
import { AiChat, type AiPreset } from "./AiChat";
import { leaveActiveRoom, setFloating } from "../social/activeRoom";
import { joinRoom } from "../social/joinRoom";
import { OverflowMenu, type MenuItem } from "./OverflowMenu";
import { roomContext } from "./aiContext";
import { byPerson } from "../social/presence";
import { AppIcon } from "./ui/AppIcons";

/** Who is in the group's room right now, without entering it. */
export function usePresence(group: Group, inside: boolean): string[] {
  const [present, setPresent] = useState<string[]>([]);
  useEffect(() => {
    if (inside) return;
    let stop: (() => void) | undefined, gone = false;
    watchPresence(group, setPresent).then((s) => (gone ? s() : (stop = s))).catch(() => {});
    return () => { gone = true; stop?.(); };
  }, [group.id, inside]); // eslint-disable-line react-hooks/exhaustive-deps
  return present;
}

/** Enter the room of this group: a quiet entry, the microphone stays off until asked for. */
export function useJoin(group: Group, staffName?: string) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ busy: boolean; err: string }>({ busy: false, err: "" });
  const join = async () => {
    setState({ busy: true, err: "" });
    try {
      await joinRoom(group, staffName || (await getKV<string>("settings.displayName", "")) || t("feed.anonymous"));
      setState({ busy: false, err: "" });
    } catch (e) { setState({ busy: false, err: errMsg(e) }); }
  };
  return { join, ...state };
}

export function useRoom(room: StudyRoom | null) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => room?.subscribe(force), [room]);
}

const ctl = "flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl px-2 text-sm transition";
const ctlOff = "text-slate-700 hover:bg-slate-100", ctlOn = "bg-brand-100 text-brand-800", ctlAlert = "bg-red-50 text-red-700 hover:bg-red-100";

function useVoice(room: StudyRoom) {
  const { t } = useTranslation();
  const [err, setErr] = useState("");
  const mic = async () => {
    setErr("");
    if (room.localStream) { room.toggleMute(); return; }
    try { await room.joinVoice(); } catch (e) { setErr(/Permission|NotAllowed/.test(errMsg(e)) ? t("room.micDenied") : errMsg(e)); }
  };
  return { mic, err, setErr };
}

function MicButton({ room, onClick, wide }: { room: StudyRoom; onClick: () => void; wide?: boolean }) {
  const { t } = useTranslation();
  const label = !room.localStream ? t("room.joinVoice") : room.muted ? t("room.unmute") : t("room.mute");
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={!!room.localStream && !room.muted}
      className={`${ctl} ${!room.localStream ? ctlOff : room.muted ? ctlAlert : ctlOn}`}><AppIcon n="mic" />{wide && <span className="hidden sm:inline">{label}</span>}</button>
  );
}
function ListenButton({ room, wide }: { room: StudyRoom; wide?: boolean }) {
  const { t } = useTranslation();
  const label = room.listening ? t("room.deafen") : t("room.listen");
  return (
    <button type="button" onClick={() => room.toggleListening()} aria-pressed={room.listening} aria-label={label} title={room.listening ? t("room.deafenHint") : t("room.listenHint")}
      className={`${ctl} ${room.listening ? ctlOn : ctlOff}`}><AppIcon n={room.listening ? "headphones" : "volumeOff"} />{wide && <span className="hidden sm:inline">{label}</span>}</button>
  );
}

/** The room in one small strip, for the other tabs and the full-screen board. */
export function RoomStrip({ room, onOpen, bare }: { room: StudyRoom; onOpen?: () => void; bare?: boolean }) {
  const { t } = useTranslation();
  useRoom(room);
  const { mic, err } = useVoice(room);
  const n = room.people().others.length + 1;
  const count = <><span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />{bare && <span aria-hidden className="text-xs tabular-nums sm:hidden">{n}</span>}<span className={bare ? "truncate max-sm:sr-only" : "truncate"}>{t("room.inRoom", { count: n })}</span></>;
  return (
    <div className={`flex items-center gap-0.5 card rounded-2xl bg-white/95 p-1 ${bare ? "shadow-lg" : "shadow-sm"}`}>
      {onOpen ? <button type="button" onClick={onOpen} className={`${ctl} me-auto min-w-0 ${ctlOff}`}>{count}</button>
        : <span className="me-auto flex min-w-0 items-center gap-1.5 px-2 text-sm text-slate-700">{count}</span>}
      {err && <span role="alert" title={err} className="px-1 text-red-700"><AppIcon n="alert" /></span>}
      <MicButton room={room} onClick={() => void mic()} />
      <ListenButton room={room} />
      <button type="button" onClick={() => void leaveActiveRoom()} aria-label={t("room.leave")} title={t("room.leave")} className={`${ctl} text-red-700 hover:bg-red-50`}><AppIcon n="logout" /></button>
      <MutedByNotice room={room} />
    </div>
  );
}

/** The live room tab, from inside. */
export function RoomView({ room, groupName, onBoard }: { room: StudyRoom; groupName: string; onBoard: () => void }) {
  const { t } = useTranslation();
  useRoom(room);
  const peers = room.view();
  const { mic, err, setErr } = useVoice(room);
  const crowded = room.crowded;
  const canShare = typeof navigator.mediaDevices?.getDisplayMedia === "function";
  async function video(kind: "camera" | "screen") {
    setErr("");
    if (room.videoKind === kind) { room.stopVideo(); return; }
    try { if (kind === "camera") await room.startCamera(); else await room.startScreen(); }
    catch (e) {
      const m = errMsg(e);
      if (kind === "screen" && /NotAllowed|Permission/.test(m)) return; // closed the picker
      setErr(m === "CROWDED" ? t("room.crowded", { max: MESH_LIMIT }) : /NotAllowed|Permission/.test(m) ? t("room.camDenied") : /NotFound|DevicesNotFound/.test(m) ? t("room.noCam") : m);
    }
  }
  const cam = room.videoKind === "camera", screen = room.videoKind === "screen";
  const camLabel = t(cam ? "room.camOff" : "room.camOn"), shareLabel = t(screen ? "room.shareStop" : "room.share");
  const more: MenuItem[] = [
    { icon: "window", label: t("room.float"), run: () => setFloating(true) },
    ...(peers.length ? [{ icon: "volumeOff", label: t("room.muteAll"), run: () => { room.muteEveryone(); toast(t("room.mutedEveryone")); } }] : []),
    ...(room.localStream ? [{ icon: "xCircle", label: t("room.leaveVoice"), run: () => { void room.leaveVoice(); } }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Participants room={room} peers={peers} />
        <div className="ms-auto flex w-full items-center justify-center gap-0.5 card rounded-2xl bg-white p-1 shadow-sm sm:w-auto" role="toolbar" aria-label={t("room.controls")}>
          <MicButton room={room} onClick={() => void mic()} wide />
          <ListenButton room={room} wide />
          <button type="button" onClick={() => void video("camera")} disabled={crowded && !cam} aria-pressed={cam} aria-label={camLabel} title={camLabel} className={`${ctl} ${cam ? ctlOn : ctlOff}`}><AppIcon n="camera" /></button>
          {canShare && <button type="button" onClick={() => void video("screen")} aria-pressed={screen} aria-label={shareLabel} title={shareLabel} className={`${ctl} ${screen ? ctlOn : ctlOff}`}><AppIcon n="monitor" /></button>}
          <button type="button" onClick={onBoard} aria-label={t("group.tab.board")} title={t("group.tab.board")} className={`${ctl} ${ctlOff}`}><AppIcon n="shapes" /></button>
          <OverflowMenu label={t("common.more")} items={more} />
          <button type="button" onClick={() => void leaveActiveRoom()} className={`${ctl} ${ctlAlert} px-3`}><AppIcon n="logout" /> <span className="hidden sm:inline">{t("room.leave")}</span><span className="sr-only sm:hidden">{t("room.leave")}</span></button>
        </div>
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {!room.listening && peers.length > 0 && <p className="text-xs text-slate-500"><AppIcon n="volumeOff" /> {t("room.notListening")}</p>}
      <MutedByNotice room={room} />
      {crowded && <Alert tone="warn">{t("room.crowded", { max: MESH_LIMIT })}</Alert>}
      {room.screenTakenBy && <Alert tone="info"><AppIcon n="monitor" /> {t("room.screenTaken", { name: room.screenTakenBy })}</Alert>}
      <VideoGrid room={room} peers={peers} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Card><Notes room={room} groupName={groupName} /></Card>
        <div className="flex min-w-0 flex-col gap-4">
          <Timer room={room} />
          <Chat room={room} />
        </div>
      </div>
      <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("room.privacy")}</p>
    </div>
  );
}

function MutedByNotice({ room }: { room: StudyRoom }) {
  const { t } = useTranslation();
  const seen = useRef(0);
  useEffect(() => {
    if (room.mutedBy && room.mutedBy.ts !== seen.current) { seen.current = room.mutedBy.ts; toast(t("room.mutedByOther", { name: room.mutedBy.name })); }
  });
  return null;
}

/** Who is talking, looked at a few times a second while anyone has a microphone on. */
function useSpeaking(room: StudyRoom, on: boolean) {
  const [now, setNow] = useState("");
  useEffect(() => {
    if (!on) { setNow(""); return; }
    const id = setInterval(() => setNow(room.speaking().join()), 400);
    return () => clearInterval(id);
  }, [room, on]);
  return now.split(",");
}

const rank = (s: PeerView["status"]) => ["failed", "connecting", "relay", "connected"].indexOf(s);
function Participants({ room, peers }: { room: StudyRoom; peers: PeerView[] }) {
  const { t } = useTranslation();
  const { mine, others } = byPerson(peers, room.authorKey || undefined);
  const devices = (n: number) => n > 1 && <span className="rounded bg-white/70 px-1 text-[11px]">{t("room.devices", { count: n })}</span>;
  const speaking = useSpeaking(room, others.some((o) => o.sessions.some((s) => s.stream?.getAudioTracks().length)));
  const me = room.me.name, muted = room.muted, voice = !!room.localStream;
  const dot = (s: PeerView["status"]) => (s === "connected" || s === "relay" ? "bg-emerald-500" : s === "failed" ? "bg-red-500" : "bg-amber-400");
  return (
    <div className="min-w-0 flex-1">
      <ul className="flex flex-wrap gap-2 text-sm" aria-label={t("room.participants")}>
        <li className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-brand-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> {me} ({t("room.you")}){voice && (muted ? <span role="img" aria-label={t("room.muted")} title={t("room.muted")}><AppIcon n="volumeOff" /></span> : <span role="img" aria-label={t("room.micOn")} title={t("room.micOn")}><AppIcon n="mic" /></span>)}{devices(mine.length + 1)}
        </li>
        {others.map(({ sessions }) => {
          // One person, maybe on a phone and a computer: the best connection speaks for them.
          const p = [...sessions].sort((a, b) => rank(b.status) - rank(a.status))[0];
          const heard = sessions.filter((x) => x.stream?.getAudioTracks().length), off = heard.length > 0 && heard.every((x) => room.mutedPeers.has(x.id));
          const toggle = () => { for (const x of heard) if (room.mutedPeers.has(x.id) === off) room.togglePeerMute(x.id); };
          const label = off ? t("room.unmutePeer", { name: p.name }) : t("room.mutePeer", { name: p.name });
          return (
            <li key={p.who ?? p.id} data-speaking={sessions.some((x) => speaking.includes(x.id)) || undefined} className={`flex items-center gap-1 rounded-full py-1 ps-3 pe-1 ${sessions.some((x) => speaking.includes(x.id)) ? "ring-2 ring-brand-600" : ""} ${off ? "bg-slate-200 text-slate-500" : "bg-slate-100"}`} title={t(`room.status.${p.status}`)}>
              <span className={`h-2 w-2 rounded-full ${dot(p.status)}`} /> {p.card && <ProfileAvatar card={p.card} name={p.name} size={24} />}{p.name}{devices(sessions.length)}{heard.length ? <span role="img" aria-label={t("room.micOn")}><AppIcon n="volume" /></span> : ""}
              {p.status === "connected" && p.path && <span className="rounded bg-white px-1 text-[11px] text-slate-500" title={t(`room.path.${p.path}Hint`)}>{t(`room.path.${p.path}`)}</span>}
              {heard.length ? <button className="ms-1 rounded-full px-1.5 py-0.5 text-xs hover:bg-white" onClick={toggle} aria-pressed={off} aria-label={label} title={label}><AppIcon n={off ? "volumeOff" : "volume"} /></button> : null}
            </li>
          );
        })}
      </ul>
      {others.some((x) => x.sessions[0].card?.status) && <ul data-room-status className="mt-2 space-y-0.5 text-xs text-slate-600">{others.map((x) => x.sessions[0]).filter((p) => p.card?.status).map((p) => <li key={p.id} className="break-words"><b>{p.name}:</b> <bdi>{p.card!.status}</bdi></li>)}</ul>}
      {peers.length === 0 && <p className="mt-2 text-xs text-slate-500">{t("room.waiting")}</p>}
      {peers.some((p) => p.status === "relay") && <p data-room-relay className="mt-2 text-xs text-slate-600"><AppIcon n="info" /> {t("room.relayHint")}</p>}
      {peers.some((p) => p.status === "failed") && <p className="mt-2 text-xs text-red-700">{t("room.failedHint")}</p>}
    </div>
  );
}

function VideoGrid({ room, peers }: { room: StudyRoom; peers: PeerView[] }) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  // The presenter's screen is large by default; anyone can pick another tile or none.
  const presenting = room.presenter ? (room.presenter.id === room.me.id ? "me" : room.presenter.id) : null;
  const focus = picked === undefined ? presenting : picked;
  const setFocus = (id: string | null) => setPicked(id);
  const mine = useMemo(() => (room.videoTrack ? new MediaStream([room.videoTrack]) : undefined), [room.videoTrack]);
  const tiles = [
    ...(mine ? [{ id: "me", name: `${room.me.name} (${t("room.you")})`, stream: mine, mirror: room.videoKind === "camera", screen: room.videoKind === "screen" }] : []),
    ...peers.filter((p) => p.video && p.stream).map((p) => ({ id: p.id, name: p.id === room.presenter?.id ? `${p.name} · ${t("room.presenting")}` : p.name, stream: p.stream!, mirror: false, screen: p.id === room.presenter?.id })),
  ];
  if (!tiles.length) return null;
  const big = tiles.find((x) => x.id === focus);
  return (
    <div className={big ? "space-y-2" : `grid gap-2 ${tiles.length === 1 ? "max-w-xl" : "grid-cols-2 lg:grid-cols-3"}`}>
      {(big ? [big, ...tiles.filter((x) => x !== big)] : tiles).map((x, i) => (
        <button key={x.id} type="button" onClick={() => setFocus(focus === x.id ? null : x.id)} title={focus === x.id ? t("room.unfocus") : t("room.enlarge")}
          className={`relative overflow-hidden rounded-xl bg-slate-900 ${big && i > 0 ? "inline-block w-32 me-2 aspect-video" : "block w-full aspect-video"}`}>
          <VideoEl stream={x.stream} mirror={x.mirror} contain={x.screen || (big === x)} />
          <span className="absolute bottom-1 start-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] text-white">{x.name}</span>
        </button>
      ))}
    </div>
  );
}

function VideoEl({ stream, mirror, contain }: { stream: MediaStream; mirror: boolean; contain: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  // Muted: sound plays through RemoteAudio, which follows the room's listen and mute choices.
  return <video ref={ref} autoPlay playsInline muted className={`h-full w-full ${contain ? "object-contain" : "object-cover"} ${mirror ? "-scale-x-100" : ""}`} />;
}

function Timer({ room }: { room: StudyRoom }) {
  const { t } = useTranslation();
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const id = setInterval(() => {
      if (room.advanceTimerIfDone()) chime();
      tick();
    }, 500);
    return () => clearInterval(id);
  }, [room]);
  const s = room.timer;
  const left = timeLeft(s);
  const mm = String(Math.floor(left / 60_000)).padStart(2, "0");
  const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, "0");
  const start = () => room.setTimer({ phase: s.phase, running: true, remainingMs: left, endsAt: Date.now() + left });
  const pause = () => room.setTimer({ phase: s.phase, running: false, remainingMs: left, endsAt: 0 });
  const reset = (phase: "focus" | "break") => { const f = freshTimer(phase); room.setTimer({ phase, running: false, remainingMs: f.remainingMs, endsAt: 0 }); };
  return (
    <section className="card rounded-2xl bg-white p-4 text-center shadow-sm" aria-label={t("room.timer")}>
      <div className="text-xs font-medium text-slate-500">{s.phase === "focus" ? t("room.focus", { min: FOCUS_MIN }) : t("room.break", { min: BREAK_MIN })}</div>
      <div className={`font-mono text-4xl font-bold tabular-nums ${s.phase === "focus" ? "text-brand-700" : "text-emerald-700"}`} dir="ltr" role="timer">{mm}:{ss}</div>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {s.running ? <Button variant="subtle" onClick={pause}><AppIcon n="pause" /> {t("room.pause")}</Button> : <Button onClick={start}><AppIcon n="play" /> {t("room.start")}</Button>}
        <Button variant="ghost" onClick={() => reset("focus")}>{t("room.resetFocus")}</Button>
        <Button variant="ghost" onClick={() => reset("break")}>{t("room.resetBreak")}</Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">{t("room.timerShared")}</p>
    </section>
  );
}

function chime() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
    o.connect(g).connect(ctx.destination);
    o.onended = () => void ctx.close(); // browsers allow only a few open at once
    o.start();
    o.stop(ctx.currentTime + 0.8);
  } catch { /* audio not available */ }
}

function Notes({ room, groupName }: { room: StudyRoom; groupName: string }) {
  const { t } = useTranslation();
  const [text, setText] = useState(room.notes.text);
  const [ai, setAi] = useState(false);
  const [info, setInfo] = useState("");
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editing = useRef(false);
  /** Notes as they were when I started typing; my edit is merged on top of whatever arrived since. */
  const base = useRef<BlockDoc | null>(null);
  // Take incoming edits unless I am in the middle of typing.
  useEffect(() => { if (!editing.current) setText(room.notes.text); }, [room.notes]);
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => { clearTimeout(typing.current); pending.current?.(); }, []); // the last words before moving to another tab
  function change(v: string) {
    setText(v);
    if (!editing.current) base.current = room.doc;
    editing.current = true;
    clearTimeout(typing.current);
    pending.current = () => {
      pending.current = null;
      room.setNotes(v, base.current ?? room.doc);
      editing.current = false; base.current = null;
      setText(room.notes.text);
    };
    typing.current = setTimeout(() => pending.current?.(), 400);
  }
  return (
    <section className="space-y-2" aria-label={t("room.notes")}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold"><AppIcon n="clipboard" /> {t("room.notes")}</h3>
        {room.notes.by && <span className="text-xs text-slate-500">{t("room.lastEdit", { name: room.notes.by })}</span>}
      </div>
      <Textarea rows={8} value={text} onChange={(e) => change(e.target.value)} placeholder={t("room.notesPh")} />
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="!px-2 !py-1 text-xs" disabled={!text.trim()} onClick={async () => {
          try { setInfo(t("cloud.savedTo", { name: await saveToCloud(`${t("room.notes")} ${new Date().toISOString().slice(0, 10)}`, text) })); }
          catch (e) { setInfo(errMsg(e) === "NO_CLOUD" ? t("cloud.noCloud") : errMsg(e)); }
        }}>{t("cloud.save")}</Button>
        <Button variant={ai ? "primary" : "ghost"} className="!px-2 !py-1 text-xs" aria-pressed={ai} onClick={() => setAi(!ai)}>{t("chat.roomAi")}</Button>
        {info && <span className="text-xs text-slate-600">{info}</span>}
      </div>
      {ai && (!text.trim() && !room.chat.length
        ? <p className="text-xs text-slate-500">{t("chat.roomEmpty")}</p>
        : <AiChat compact scope={`room:${groupName}`} about={`${t("room.title")} · ${groupName}`} contextLabel={t("chat.roomCtx")}
            context={roomContext(text, room.chat)} presets={t("chatPresets.room", { returnObjects: true }) as AiPreset[]}
            shareTitle={`${groupName} — ${t("room.notes")}`} insertLabel={t("chat.roomInsert")} onInsert={(x) => change(text.trim() ? `${text.trimEnd()}\n\n${x}` : x)} />)}
    </section>
  );
}

/** The hour, with the date for lines of another day. */
const when = (ts: number, lang: string) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit", ...(new Date(ts).toDateString() === new Date().toDateString() ? {} : { day: "numeric", month: "numeric" }) }).format(ts);

function Chat({ room }: { room: StudyRoom }) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [room.chat.length]);
  return (
    <section className="flex h-80 flex-col card rounded-2xl bg-white shadow-sm" aria-label={t("room.chat")}>
      <h3 className="border-b border-slate-200 px-3 py-2 text-sm font-semibold"><AppIcon n="chat" /> {t("room.chat")}</h3>
      <div className="flex-1 space-y-1 overflow-y-auto p-3 text-sm" aria-live="polite">
        {room.chat.length === 0 && <p className="text-xs text-slate-500">{t("room.chatEmpty")}</p>}
        {room.chat.map((c) => (
          <div key={c.id} className={c.mine ? "text-end" : ""}>
            <span className={`inline-block max-w-[85%] rounded-lg px-2 py-1 ${c.mine ? "bg-brand-700 text-white" : "bg-slate-100"}`}>
              {!c.mine && <b className="me-1 text-xs">{c.name}:</b>}{c.text}
              <time dateTime={new Date(c.ts).toISOString()} className={`ms-2 text-xs ${c.mine ? "text-white/80" : "text-slate-500"}`}>{when(c.ts, i18n.language)}</time>
            </span>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-slate-200 p-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { room.sendChat(text.trim()); setText(""); } }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("room.chatPh")} className="flex-1" />
        <Button type="submit" disabled={!text.trim()}>{t("room.send")}</Button>
      </form>
    </section>
  );
}
