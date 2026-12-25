/**
 * App-level part of a live study room: plays everyone's sound on every screen, and shows the
 * cameras in a small floating window when you leave the group page (or press "Float cameras").
 * The window can be dragged, resized, switched between three sizes, or moved out of the browser
 * into its own always-on-top window where the browser supports Document Picture-in-Picture.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { leaveActiveRoom, setFloating, useActiveRoom, useFloating } from "../social/activeRoom";
import type { StudyRoom } from "../social/rtc";
import { segments, useRoute } from "./hooks";
import { visibleRoutes } from "../workspace/pane";
import { AppIcon } from "./ui/AppIcons";

type Size = "pill" | "tile" | "wide";
const WIDTH: Record<Size, number> = { pill: 280, tile: 300, wide: 460 };
const MARGIN = 12;

function useRoomTick(room?: StudyRoom) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => room?.subscribe(force), [room]);
}

function Audio({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  return <audio ref={ref} autoPlay muted={muted} />;
}

function Video({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className={`h-full w-full object-cover ${mirror ? "-scale-x-100" : ""}`} />;
}

/** Keep a box of this size inside the window. */
export function clampPos(x: number, y: number, w: number, h: number, vw: number, vh: number) {
  return { x: Math.min(Math.max(MARGIN, x), Math.max(MARGIN, vw - w - MARGIN)), y: Math.min(Math.max(MARGIN, y), Math.max(MARGIN, vh - h - MARGIN)) };
}

/** Usable height: on phones the bottom menu bar takes the last ~72px. */
const usableH = () => innerHeight - (innerWidth < 768 ? 72 : 0);

export default function RoomDock() {
  const active = useActiveRoom();
  const floating = useFloating();
  useRoute();
  const room = active?.room;
  useRoomTick(room);
  if (!active || !room) return null;
  const onRoomPage = visibleRoutes().map(segments).some((r) => r[0] === "groups" && r[1] === active.groupId);
  return (
    <>
      {/* Sound for the whole room lives here, so it keeps playing on every screen. */}
      <div hidden>{room.view().map((p) => p.stream && <Audio key={p.id} stream={p.stream} muted={!room.listening || room.mutedPeers.has(p.id)} />)}</div>
      {(floating || !onRoomPage) && <Floating room={room} groupId={active.groupId} groupName={active.groupName} />}
    </>
  );
}

function Floating({ room, groupId, groupName }: { room: StudyRoom; groupId: string; groupName: string }) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "he";
  const [size, setSize] = useState<Size>(() => (innerWidth < 640 ? "pill" : "tile"));
  const [width, setWidth] = useState<number | null>(null);
  const w = Math.min(width ?? WIDTH[size], innerWidth - 2 * MARGIN);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(() => ({ x: rtl ? MARGIN : innerWidth - WIDTH[size] - MARGIN - 70, y: innerHeight - 260 }));
  const [pinned, setPinned] = useState<string | null>(null);
  const [pip, setPip] = useState<Window | null>(null);

  // Stay on screen when the window or the box changes size.
  useEffect(() => {
    const fit = () => { const h = box.current?.offsetHeight ?? 120; setPos((p) => clampPos(p.x, p.y, w, h, innerWidth, usableH())); };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [w, size]);

  const peers = room.view(), people = room.people().others;
  const mine = useMemo(() => (room.videoTrack ? new MediaStream([room.videoTrack]) : undefined), [room.videoTrack]);
  const tiles = [
    ...(mine ? [{ id: "me", name: t("room.you"), stream: mine, mirror: room.videoKind === "camera" }] : []),
    ...peers.filter((p) => p.video && p.stream).map((p) => ({ id: p.id, name: p.name, stream: p.stream!, mirror: false })),
  ];
  const main = tiles.find((x) => x.id === pinned) ?? tiles.find((x) => x.id === room.presenter?.id) ?? tiles.find((x) => x.id !== "me") ?? tiles[0];

  const drag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const sx = e.clientX - pos.x, sy = e.clientY - pos.y;
    const move = (ev: PointerEvent) => setPos(clampPos(ev.clientX - sx, ev.clientY - sy, w, box.current?.offsetHeight ?? 120, innerWidth, usableH()));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };
  const resize = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, w0 = w;
    const move = (ev: PointerEvent) => setWidth(Math.max(220, Math.min(720, innerWidth - pos.x - MARGIN, w0 + ev.clientX - sx)));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };

  const canPip = typeof window !== "undefined" && "documentPictureInPicture" in window;
  async function popOut() {
    try {
      const api = (window as unknown as { documentPictureInPicture: { requestWindow(o: { width: number; height: number }): Promise<Window> } }).documentPictureInPicture;
      const win = await api.requestWindow({ width: 420, height: 300 });
      // Same look in the new window: copy this page's styles.
      for (const n of document.querySelectorAll('style, link[rel="stylesheet"]')) win.document.head.appendChild(n.cloneNode(true));
      win.document.documentElement.className = document.documentElement.className;
      win.document.documentElement.dir = document.documentElement.dir;
      win.document.body.className = "bg-slate-50 m-0";
      win.addEventListener("pagehide", () => setPip(null), { once: true });
      setPip(win);
    } catch { /* the user closed it, or the browser said no */ }
  }
  useEffect(() => () => { pip?.close(); }, [pip]);

  const btn = "flex h-9 min-w-9 items-center justify-center rounded-lg px-1.5 text-sm transition hover:bg-slate-100";
  const controls = (
    <div className="flex flex-wrap items-center gap-0.5">
      {room.localStream
        ? <button type="button" className={`${btn} ${room.muted ? "text-red-600" : ""}`} onClick={() => room.toggleMute()} aria-pressed={room.muted} aria-label={room.muted ? t("room.unmute") : t("room.mute")} title={room.muted ? t("room.unmute") : t("room.mute")}>{room.muted ? <AppIcon n="volumeOff" /> : <AppIcon n="mic" />}</button>
        : <button type="button" className={btn} onClick={() => void room.joinVoice().catch(() => {})} aria-label={t("room.joinVoice")} title={t("room.joinVoice")}><AppIcon n="mic" /></button>}
      <button type="button" className={`${btn} ${room.videoKind === "camera" ? "bg-brand-50" : ""}`} aria-pressed={room.videoKind === "camera"}
        onClick={() => (room.videoKind === "camera" ? room.stopVideo() : void room.startCamera().catch(() => {}))} aria-label={room.videoKind === "camera" ? t("room.camOff") : t("room.camOn")} title={room.videoKind === "camera" ? t("room.camOff") : t("room.camOn")}><AppIcon n="camera" /></button>
      {!pip && <button type="button" className={btn} onClick={() => { setWidth(null); setSize(size === "pill" ? "tile" : size === "tile" ? "wide" : "pill"); }} aria-label={t("room.dock.size")} title={t("room.dock.size")}>⤢</button>}
      {canPip && !pip && <button type="button" className={btn} onClick={() => void popOut()} aria-label={t("room.dock.popOut")} title={t("room.dock.popOut")}>⧉</button>}
      <button type="button" className={btn} onClick={() => { pip?.close(); setFloating(false); location.hash = `#/groups/${groupId}`; }} aria-label={t("room.dock.back")} title={t("room.dock.back")}><AppIcon n="reply" /></button>
      <button type="button" className={`${btn} text-red-600 hover:bg-red-50`} onClick={() => { pip?.close(); void leaveActiveRoom(); }} aria-label={t("room.leave")} title={t("room.leave")}><AppIcon n="logout" /></button>
    </div>
  );
  const show: Size = pip ? "wide" : size;
  const body = (
    <div className="flex h-full flex-col">
      {show !== "pill" && (tiles.length ? (
        show === "tile" ? (
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
            {main && <Video stream={main.stream} mirror={main.mirror} />}
            {main && <span className="absolute bottom-1 start-1 rounded bg-black/55 px-1.5 text-[11px] text-white">{main.name}</span>}
            {tiles.length > 1 && <span className="absolute end-1 top-1 rounded bg-black/55 px-1.5 text-[11px] text-white">+{tiles.length - 1}</span>}
          </div>
        ) : (
          <div className={`grid gap-1.5 ${tiles.length > 1 ? "grid-cols-2" : ""}`}>
            {tiles.map((x) => (
              <button key={x.id} type="button" onClick={() => setPinned(pinned === x.id ? null : x.id)} aria-pressed={pinned === x.id} title={t("room.dock.pin")}
                className={`relative aspect-video overflow-hidden rounded-xl bg-slate-900 ${pinned === x.id ? "ring-2 ring-brand-400" : ""}`}>
                <Video stream={x.stream} mirror={x.mirror} />
                <span className="absolute bottom-1 start-1 rounded bg-black/55 px-1.5 text-[11px] text-white">{pinned === x.id && <><AppIcon n="pin" />{" "}</>}{x.name}</span>
              </button>
            ))}
          </div>
        )
      ) : <p className="rounded-xl bg-slate-100 px-3 py-4 text-center text-xs text-slate-500">{t("room.dock.noVideo")}</p>)}
      <div className="mt-1.5 flex items-center gap-2">
        <div className="flex gap-0.5" aria-label={t("room.participants")}>
          {[{ id: "me", name: room.me.name }, ...people.map((x) => x.sessions[0])].slice(0, 4).map((p) => (
            <span key={p.id} title={p.name} className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-800 ring-2 ring-white">{p.name.slice(0, 1)}</span>
          ))}
        </div>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-600">{groupName} · {people.length + 1}</span>
      </div>
      <div className="mt-1">{controls}</div>
    </div>
  );

  if (pip) return createPortal(<div className="h-screen p-2" dir={rtl ? "rtl" : "ltr"}>{body}</div>, pip.document.body);
  return createPortal(
    <div ref={box} role="region" aria-label={t("room.dock.label")} onPointerDown={drag}
      className="fixed z-40 cursor-grab touch-none select-none rounded-2xl bg-white/95 p-2 shadow-xl ring-1 ring-slate-200 backdrop-blur-sm active:cursor-grabbing print:hidden"
      style={{ left: pos.x, top: pos.y, width: w }}>
      {body}
      {/* The box is placed by its left edge, so the width handle sits at the bottom-right in both directions. */}
      {show !== "pill" && <span onPointerDown={resize} aria-hidden title={t("room.dock.resize")} style={{ background: "linear-gradient(135deg,transparent 50%,rgb(148 163 184) 50%)", right: 0, bottom: 0, borderBottomRightRadius: 16 }}
        className="absolute h-4 w-4 cursor-nwse-resize opacity-60" />}
    </div>,
    document.body,
  );
}
