import { Suspense, lazy, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Group } from "../db/db";
import { getKV } from "../db/db";
import { BREAK_MIN, FOCUS_MIN, MESH_LIMIT, StudyRoom, freshTimer, nostrTransport, timeLeft, watchPresence, type PeerView } from "../social/rtc";
import type { BlockDoc } from "../social/blockdoc";
import { saveToCloud } from "../cloud";
import { Alert, Button, Card, Input, Textarea, errMsg } from "./ui";
import { toast } from "./fx";
import { AiChat, type AiPreset } from "./AiChat";
import { leaveActiveRoom, setActiveRoom, setFloating, useActiveRoom } from "../social/activeRoom";
import { roomContext } from "./aiContext";
import { AppIcon } from "./ui/AppIcons";

const Whiteboard = lazy(() => import("./Whiteboard"));

/** Card on the group page: who is in the live room now, and the way in. */
export function StudyRoomCard({ group, staffName }: { group: Group; staffName?: string }) {
  const { t } = useTranslation();
  const active = useActiveRoom();
  const room = active?.groupId === group.id ? active.room : null;
  const [present, setPresent] = useState<string[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (room) return;
    let stop: (() => void) | undefined;
    watchPresence(group, setPresent).then((s) => (stop = s)).catch(() => {});
    return () => stop?.();
  }, [group, room]);

  async function join() {
    setErr("");
    try {
      // One room at a time: joining here leaves a room open in another group.
      if (active) await leaveActiveRoom();
      const name = staffName || (await getKV<string>("settings.displayName", "")) || t("feed.anonymous");
      const r = new StudyRoom(await nostrTransport(group), name);
      await r.start();
      setActiveRoom({ room: r, groupId: group.id, groupName: group.name });
    } catch (e) { setErr(errMsg(e)); }
  }

  if (room) return <RoomView room={room} groupName={group.name} onLeave={() => void leaveActiveRoom()} />;

  return (
    <Card className="flex flex-wrap items-center gap-3">
      <div className="flex-1">
        <h2 className="font-semibold"><AppIcon n="headphones" /> {t("room.title")}</h2>
        <p className="text-xs text-slate-500">
          {present.length ? t("room.presentNow", { count: present.length, names: present.join(", ") }) : t("room.emptyNow")}
        </p>
      </div>
      <Button onClick={join}>{t("room.join")}</Button>
      {err && <Alert tone="error">{err}</Alert>}
    </Card>
  );
}

function useRoom(room: StudyRoom) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => room.subscribe(force), [room]);
}

function RoomView({ room, groupName, onLeave }: { room: StudyRoom; groupName: string; onLeave: () => void }) {
  const { t } = useTranslation();
  useRoom(room);
  const peers = room.view();
  const [voiceErr, setVoiceErr] = useState("");
  const [board, setBoard] = useState(false);
  const crowded = peers.length + 1 > MESH_LIMIT;
  const canShare = typeof navigator.mediaDevices?.getDisplayMedia === "function";
  async function video(kind: "camera" | "screen") {
    setVoiceErr("");
    try { if (kind === "camera") await room.startCamera(); else await room.startScreen(); }
    catch (e) {
      const m = errMsg(e);
      if (kind === "screen" && /NotAllowed|Permission/.test(m)) return; // closed the picker
      setVoiceErr(/NotAllowed|Permission/.test(m) ? t("room.camDenied") : /NotFound|DevicesNotFound/.test(m) ? t("room.noCam") : m);
    }
  }

  return (
    <Card className="space-y-4 border-brand-600">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="w-full font-semibold sm:w-auto sm:flex-1"><AppIcon n="headphones" /> {t("room.title")} <span className="text-sm font-normal text-slate-500">· {groupName}</span></h2>
        <Button variant={room.listening ? "subtle" : "primary"} onClick={() => room.toggleListening()} aria-pressed={room.listening} title={room.listening ? t("room.deafenHint") : t("room.listenHint")}>
          {room.listening ? <><AppIcon n="headphones" /> {t("room.deafen")}</> : <><AppIcon n="volumeOff" /> {t("room.listen")}</>}
        </Button>
        {room.localStream ? (
          <>
            <Button variant={room.muted ? "danger" : "subtle"} onClick={() => room.toggleMute()}>{room.muted ? <><AppIcon n="volumeOff" /> {t("room.unmute")}</> : <><AppIcon n="mic" /> {t("room.mute")}</>}</Button>
            <Button variant="subtle" onClick={() => room.leaveVoice()}>{t("room.leaveVoice")}</Button>
            {peers.length > 0 && <Button variant="subtle" onClick={() => { room.muteEveryone(); toast(t("room.mutedEveryone")); }} title={t("room.muteAllHint")}><AppIcon n="volumeOff" /> {t("room.muteAll")}</Button>}
          </>
        ) : (
          <Button variant="subtle" onClick={async () => {
            setVoiceErr("");
            try { await room.joinVoice(); } catch (e) { setVoiceErr(errMsg(e).includes("Permission") || errMsg(e).includes("NotAllowed") ? t("room.micDenied") : errMsg(e)); }
          }}><AppIcon n="mic" /> {t("room.joinVoice")}</Button>
        )}
        {room.videoKind === "camera"
          ? <Button variant="subtle" onClick={() => room.stopVideo()} aria-pressed><AppIcon n="camera" /> {t("room.camOff")}</Button>
          : <Button variant="subtle" onClick={() => void video("camera")}><AppIcon n="camera" /> {t("room.camOn")}</Button>}
        {canShare && (room.videoKind === "screen"
          ? <Button variant="subtle" onClick={() => room.stopVideo()} aria-pressed><AppIcon n="monitor" /> {t("room.shareStop")}</Button>
          : <Button variant="subtle" onClick={() => void video("screen")}><AppIcon n="monitor" /> {t("room.share")}</Button>)}
        <Button variant="subtle" className="ms-auto" onClick={() => setFloating(true)} title={t("room.floatHint")}><AppIcon n="window" /> {t("room.float")}</Button>
        <Button variant="subtle" className="!border-red-200 !text-red-700 hover:!bg-red-50" onClick={onLeave}><AppIcon n="logout" /> {t("room.leave")}</Button>
      </div>
      {voiceErr && <Alert tone="error">{voiceErr}</Alert>}
      {!room.listening && peers.length > 0 && <p className="text-xs text-slate-500"><AppIcon n="volumeOff" /> {t("room.notListening")}</p>}
      <MutedByNotice room={room} />
      {crowded && <Alert tone="warn">{t("room.crowded", { max: MESH_LIMIT })}</Alert>}

      {room.screenTakenBy && <Alert tone="info"><AppIcon n="monitor" /> {t("room.screenTaken", { name: room.screenTakenBy })}</Alert>}
      <Participants room={room} peers={peers} />
      <VideoGrid room={room} peers={peers} />
      <details className="rounded-xl border border-slate-200 p-3" onToggle={(e) => setBoard((e.target as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer font-medium"><AppIcon n="mark" /> {t("board.title")} {Object.keys(room.board.els).length > 0 && <span className="text-xs font-normal text-slate-500">· {t("board.count", { n: Object.keys(room.board.els).length })}</span>}</summary>
        {board && <Suspense fallback={<p className="mt-2 text-sm text-slate-500">…</p>}><div className="mt-3"><Whiteboard room={room} /></div></Suspense>}
      </details>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Timer room={room} />
          <Notes room={room} groupName={groupName} />
        </div>
        <Chat room={room} />
      </div>
      <p className="text-xs text-slate-500">{t("room.privacy")}</p>
    </Card>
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

function Participants({ room, peers }: { room: StudyRoom; peers: PeerView[] }) {
  const { t } = useTranslation();
  const me = room.me.name, muted = room.muted, voice = !!room.localStream;
  const dot = (s: PeerView["status"]) => (s === "connected" ? "bg-emerald-500" : s === "failed" ? "bg-red-500" : "bg-amber-400");
  return (
    <div>
      <ul className="flex flex-wrap gap-2 text-sm" aria-label={t("room.participants")}>
        <li className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-brand-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> {me} ({t("room.you")}){voice && (muted ? <span role="img" aria-label={t("room.muted")} title={t("room.muted")}><AppIcon n="volumeOff" /></span> : <span role="img" aria-label={t("room.micOn")} title={t("room.micOn")}><AppIcon n="mic" /></span>)}
        </li>
        {peers.map((p) => (
          <li key={p.id} className={`flex items-center gap-1 rounded-full py-1 ps-3 pe-1 ${room.mutedPeers.has(p.id) ? "bg-slate-200 text-slate-500" : "bg-slate-100"}`} title={t(`room.status.${p.status}`)}>
            <span className={`h-2 w-2 rounded-full ${dot(p.status)}`} /> {p.name}{p.stream?.getAudioTracks().length ? <span role="img" aria-label={t("room.micOn")}><AppIcon n="volume" /></span> : ""}
            {p.status === "connected" && p.path && <span className="rounded bg-white px-1 text-[10px] text-slate-500" title={t(`room.path.${p.path}Hint`)}>{t(`room.path.${p.path}`)}</span>}
            {p.stream?.getAudioTracks().length ? (
              <button className="ms-1 rounded-full px-1.5 py-0.5 text-xs hover:bg-white" onClick={() => room.togglePeerMute(p.id)} aria-pressed={room.mutedPeers.has(p.id)}
                aria-label={room.mutedPeers.has(p.id) ? t("room.unmutePeer", { name: p.name }) : t("room.mutePeer", { name: p.name })} title={room.mutedPeers.has(p.id) ? t("room.unmutePeer", { name: p.name }) : t("room.mutePeer", { name: p.name })}>
                {room.mutedPeers.has(p.id) ? <AppIcon n="volumeOff" /> : <AppIcon n="volume" />}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {peers.length === 0 && <p className="mt-2 text-xs text-slate-500">{t("room.waiting")}</p>}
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
        <button key={x.id} type="button" onClick={() => setFocus(focus === x.id ? null : x.id)} title={focus === x.id ? t("room.unfocus") : t("room.focus")}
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
    <section className="rounded-xl bg-slate-50 p-4 text-center" aria-label={t("room.timer")}>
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
  useEffect(() => () => clearTimeout(typing.current), []);
  function change(v: string) {
    setText(v);
    if (!editing.current) base.current = room.doc;
    editing.current = true;
    clearTimeout(typing.current);
    typing.current = setTimeout(() => {
      room.setNotes(v, base.current ?? room.doc);
      editing.current = false; base.current = null;
      setText(room.notes.text);
    }, 400);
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

function Chat({ room }: { room: StudyRoom }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [room.chat.length]);
  return (
    <section className="flex h-80 flex-col rounded-xl border border-slate-200 lg:h-auto" aria-label={t("room.chat")}>
      <h3 className="border-b border-slate-200 px-3 py-2 text-sm font-semibold"><AppIcon n="chat" /> {t("room.chat")}</h3>
      <div className="flex-1 space-y-1 overflow-y-auto p-3 text-sm" aria-live="polite">
        {room.chat.length === 0 && <p className="text-xs text-slate-500">{t("room.chatEmpty")}</p>}
        {room.chat.map((c) => (
          <div key={c.id} className={c.mine ? "text-end" : ""}>
            <span className={`inline-block max-w-[85%] rounded-lg px-2 py-1 ${c.mine ? "bg-brand-700 text-white" : "bg-slate-100"}`}>
              {!c.mine && <b className="me-1 text-xs">{c.name}:</b>}{c.text}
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
