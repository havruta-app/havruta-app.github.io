/**
 * Inside a study group: one calm header, one row of tabs, and only one thing on screen at a time.
 * Inviting, naming and leaving wait behind buttons.
 */
import { useClaim } from "../workspace/claim";
import { usePane } from "../workspace/pane";
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import QRCode from "qrcode";
import { db, type Group } from "../db/db";
import { inviteLink, leaveGroup } from "../social/groups";
import { GROUP_COLORS, GROUP_ICONS, lookOf, setGroupLook, useGroupLooks } from "../social/groupLook";
import { setGroupOpen } from "../social/openGroups";
import { identity } from "../social/nostr";
import { whatsappUrl } from "../social/share";
import { useActiveRoom } from "../social/activeRoom";
import { isDemo } from "../demo/mode";
import { useFocusTrap } from "../components/useFocusTrap";
import { go } from "../components/hooks";
import { Feed } from "../components/Feed";
import { GroupBoard } from "../components/GroupBoard";
import { OverflowMenu } from "../components/OverflowMenu";
import { RoomStrip, RoomView, useJoin, usePresence, useRoom } from "../components/StudyRoom";
import { AiChat, type AiPreset } from "../components/AiChat";
import { groupContext } from "../components/aiContext";
import { Alert, Button, Card, Field, Input } from "../components/ui";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";

const GroupMembers = lazy(() => import("../components/GroupMembers"));
const Whiteboard = lazy(() => import("../components/Whiteboard"));

const TABS = [["chat", "chat"], ["board", "shapes"], ["tasks", "checkSquare"], ["room", "headphones"], ["ai", "sparkles"]] as const;
type Tab = (typeof TABS)[number][0];
const tabFromHash = (hash: string): Tab => { const v = new URLSearchParams(hash.split("?")[1] ?? "").get("tab"); return TABS.find(([id]) => id === v)?.[0] ?? "chat"; };

export function GroupView({ g, courseName }: { g: Group; courseName: string }) {
  const { t } = useTranslation();
  const staffName = useLiveQuery(async () => {
    const c = await db.courses.where("courseHash").equals(g.courseHash).first();
    return (c?.role === "staff" ? (await db.accounts.get(c.accountId))?.fullname : null) ?? null;
  }, [g.courseHash]); // undefined: not known yet
  const look = lookOf(g.id, useGroupLooks());
  const active = useActiveRoom();
  const left = useRef(false); // left the room on purpose: the board does not walk back in by itself
  const room = active?.groupId === g.id ? active.room : null;
  useRoom(room);
  const was = useRef(room);
  if (was.current && !room) left.current = true;
  was.current = room;
  const present = usePresence(g, !!room);
  // On every tab, not only the discussion: who is in the group, and a new key.
  useEffect(() => { let stop: (() => void) | undefined, gone = false; void import("../social/groupSync").then((m) => { if (!gone) stop = m.watchMembers(g.id); }).catch(() => {}); return () => { gone = true; stop?.(); }; }, [g.id]);
  const pane = usePane();
  const [tab, setTabState] = useState<Tab>(() => tabFromHash(pane.hash()));
  // A link to another tab of the group that is already open (help, tour, a message) switches in place.
  useEffect(() => pane.listen(() => { if (pane.hash().startsWith(`#/groups/${g.id}`)) setTabState(tabFromHash(pane.hash())); }), [g.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dialog, setDialog] = useState<"invite" | "settings" | null>(null);
  // The address keeps the tab, so a refresh or the back button lands in the same place.
  // "Enter the room" elsewhere (the live queue) leads straight in.
  const wants = new URLSearchParams(pane.hash().split("?")[1] ?? "").has("enter");
  const setTab = (x: Tab) => { setTabState(x); pane.replace(`#/groups/${g.id}${x === "chat" ? "" : `?tab=${x}`}`); };
  const here = room ? room.people().others.length + 1 : present.length;

  const tabs = (
    <div role="tablist" data-tour="group-tabs" aria-label={g.name} className="flex w-full gap-0.5 rounded-2xl bg-slate-100 p-1 xl:w-auto">
      {TABS.map(([id, icon]) => (
        <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
          className={`relative flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-xl px-1 text-[11px] font-medium transition sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm xl:min-h-9 ${tab === id ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
          <span className="text-base sm:text-sm"><AppIcon n={icon} /></span>{t(`group.tab.${id}`)}
          {id === "room" && here > 0 && <span className="absolute end-2 top-1.5 h-2 w-2 rounded-full bg-emerald-500 sm:static" role="img" aria-label={t("room.inRoom", { count: here })} />}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <a href="#/groups" aria-label={t("common.back")} title={t("common.back")} className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="prev" /></a>
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg" style={{ background: look.color.bg, color: look.color.ink, boxShadow: `inset 0 0 0 1px ${look.color.ring}` }}><AppIcon n={look.icon} /></span>
          <div className="min-w-0">
            <h1 className="line-clamp-2 text-base font-bold leading-tight text-slate-900 sm:line-clamp-1 sm:text-lg">{g.name}</h1>
            <p className="flex items-center gap-1 truncate text-xs text-slate-500" title={t("groups.encryptedPill")}><AppIcon n={g.open ? "globe" : "lock"} /> <span className="truncate">{courseName || t(g.open ? "courseGroups.openBadge" : "courseGroups.privateBadge")}</span></p>
          </div>
        </div>
        <div className="order-last w-full xl:order-none xl:w-auto">{tabs}</div>
        <div className="flex shrink-0 items-center gap-1">
          {here > 0 && !room && <button type="button" onClick={() => setTab("room")} className="hidden min-h-9 items-center gap-1.5 rounded-full bg-emerald-50 px-3 text-xs font-medium text-emerald-800 sm:flex"><span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" />{t("room.inRoom", { count: here })}</button>}
          <Button variant="subtle" className="!px-3" aria-label={t("group.invite")} title={t("groups.invite")} onClick={() => setDialog("invite")}><AppIcon n="link" /> <span className="hidden sm:inline">{t("group.invite")}</span></Button>
          <OverflowMenu label={t("common.more")} items={[
            { icon: "sliders", label: t("group.settings"), run: () => setDialog("settings") },
            { icon: "logout", label: t("groups.leave"), danger: true, run: () => { if (confirm(t("groups.leaveConfirm"))) void leaveGroup(g.id).then(() => go("groups")); } },
          ]} />
        </div>
      </div>
      {g.lost && <Alert tone="warn">{t("group.lost")}</Alert>}
      {room && tab !== "room" && tab !== "board" && <RoomStrip room={room} onOpen={() => setTab("room")} />}

      <div role="tabpanel" aria-label={t(`group.tab.${tab}`)}>
        {tab === "chat" && <Feed courseHash={g.courseHash} groupId={g.id} context={courseName} showAds={false} staffName={staffName ?? undefined} />}
        {tab === "tasks" && <GroupBoard g={g} />}
        {tab === "ai" && <GroupAi g={g} courseName={courseName} />}
        {tab === "room" && (room ? <Once what={`room:${g.id}`}><RoomView room={room} groupName={g.name} onBoard={() => setTab("board")} /></Once>
          : <Enter g={g} staffName={staffName} icon="headphones" title={t("room.title")} auto={wants && !active && !left.current} body={present.length ? t("room.presentNow", { count: present.length, names: present.join(", ") }) : t("group.roomEmpty")} cta={t("room.join")} />)}
        {tab === "board" && (room
          ? <Once what={`board:${g.id}`} board><Fill>{(h) => <Suspense fallback={<div className="skeleton rounded-2xl" style={{ height: h }} />}><Whiteboard room={room} height={h} corner={<RoomStrip room={room} bare />} /></Suspense>}</Fill></Once>
          : <Enter g={g} staffName={staffName} auto={!active && !left.current} icon="shapes" title={t("board.title")} body={t("group.boardEmpty")} cta={t("group.openBoard")} />)}
      </div>
      {dialog === "invite" && <InviteDialog g={g} courseName={courseName} ring={look.color.ring} onClose={() => setDialog(null)} />}
      {dialog === "settings" && <SettingsDialog g={g} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** A live room or its board is drawn in one pane at a time; the other pane offers the way to it. */
function Once({ what, board, children }: { what: string; board?: boolean; children: ReactNode }) {
  const { t } = useTranslation(), { takenBy, goThere } = useClaim(what);
  if (!takenBy) return children;
  return (
    <div className="flex min-h-80 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 px-6 py-12 text-center" data-room-taken>
      <IconBadge n={board ? "shapes" : "headphones"} tone="teal" size={44} />
      <p className="font-semibold text-slate-900">{t(board ? "workspace.boardOpen" : "workspace.roomOpen")}</p>
      <Button onClick={goThere}>{t("workspace.goToPane")}</Button>
    </div>
  );
}

/** Gives its child everything from here to the bottom of the window. */
function Fill({ children }: { children: (height: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(480);
  useLayoutEffect(() => {
    const measure = () => {
      let top = 0;
      for (let e: HTMLElement | null = box.current; e; e = e.offsetParent as HTMLElement | null) top += e.offsetTop; // unlike a rectangle, not moved by the entry animation
      setH(Math.max(340, innerHeight - top - (innerWidth < 768 ? 78 : 14)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    addEventListener("resize", measure);
    return () => { ro.disconnect(); removeEventListener("resize", measure); };
  }, []);
  return <div ref={box}>{children(h)}</div>;
}

/** What the board and the live room show before you enter: one line and one button. */
function Enter({ g, staffName, auto, icon, title, body, cta }: { g: Group; staffName?: string | null; auto?: boolean; icon: string; title: string; body: string; cta: string }) {
  const { join, busy, err } = useJoin(g, staffName ?? undefined);
  // The board opens at once. The microphone and camera stay off until someone turns them on.
  const [direct] = useState(!!auto), went = useRef(false);
  useEffect(() => { if (direct && staffName !== undefined && !went.current) { went.current = true; void join(); } }, [direct, staffName]); // eslint-disable-line react-hooks/exhaustive-deps
  if (direct && !err) return <div role="status" aria-label={title} className="skeleton min-h-80 rounded-2xl" />;
  return (
    <div className="flex min-h-80 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 px-6 py-12 text-center">
      <IconBadge n={icon} tone="teal" size={56} />
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      <p className="max-w-sm text-sm text-slate-600">{body}</p>
      <Button onClick={() => void join()} disabled={busy}>{busy ? <span className="animate-spin"><AppIcon n="refresh" /></span> : <AppIcon n={icon} />} {cta}</Button>
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="max-h-[92dvh] w-full max-w-sm animate-pop space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-center"><h2 className="me-auto text-lg font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button></div>
        {children}
      </div>
    </div>, document.body);
}

function InviteDialog({ g, courseName, ring, onClose }: { g: Group; courseName: string; ring: string; onClose: () => void }) {
  const { t } = useTranslation();
  const link = inviteLink(g);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { void QRCode.toDataURL(link, { margin: 1, width: 440, color: { dark: "#1e3a5f", light: "#ffffff" } }).then(setQr); }, [link]);
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  const text = t("groups.shareText", { name: g.name, course: courseName });
  if (isDemo()) return <Dialog title={t("groups.invite")} onClose={onClose}><Alert tone="warn">{t("groups.demoNoInvite")}</Alert></Dialog>;
  return (
    <Dialog title={t("groups.invite")} onClose={onClose}>
      <p className="text-sm text-slate-600">{t("groups.inviteHow")}</p>
      {qr && <div className="mx-auto w-fit rounded-2xl bg-white p-3" style={{ boxShadow: `inset 0 0 0 1px ${ring}` }}><img src={qr} alt={t("groups.invite")} width={200} height={200} className="rounded-lg" /></div>}
      <div className="grid gap-2">
        <Button onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
          {copied ? <><AppIcon n="check" /> {t("common.copied")}</> : <><AppIcon n="link" /> {t("groups.copyLink")}</>}
        </Button>
        <div className="grid grid-flow-col auto-cols-fr gap-2">
          {canShare && <Button variant="subtle" onClick={() => navigator.share({ title: g.name, text, url: link }).catch(() => {})}><AppIcon n="upload" /> {t("group.shareOther")}</Button>}
          <Button variant="subtle" onClick={() => {
            // The link carries the group key: say so before it goes to a chat with other people in it.
            if (confirm(t("share.groupWarn"))) window.open(whatsappUrl(`${text} ${link}`), "_blank", "noopener,noreferrer");
          }}><AppIcon n="chat" /> WhatsApp</Button>
        </div>
      </div>
      <p className="text-xs text-slate-500">{t("groups.inviteNote")}</p>
      <OpenToggle g={g} />
    </Dialog>
  );
}

function SettingsDialog({ g, onClose }: { g: Group; onClose: () => void }) {
  const { t } = useTranslation();
  const l = lookOf(g.id, useGroupLooks());
  const color = GROUP_COLORS.findIndex((c) => c.id === l.color.id), icon = GROUP_ICONS.indexOf(l.icon);
  const [name, setName] = useState(g.name);
  const save = async () => { const v = name.trim(); if (v && v !== g.name) await db.groups.update(g.id, { name: v }); onClose(); };
  return (
    <Dialog title={t("group.settings")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={t("groups.name")} hint={t("group.nameHint")}><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <div role="radiogroup" aria-label={t("groups.color")} className="flex flex-wrap gap-2">
          {GROUP_COLORS.map((c, i) => <button key={c.id} type="button" role="radio" aria-checked={i === color} aria-label={t(`groups.colors.${c.id}`)} onClick={() => void setGroupLook(g.id, { color: i, icon })} className={`h-9 w-9 rounded-full ${i === color ? "ring-2 ring-brand-600" : ""}`} style={{ background: c.bg, boxShadow: i === color ? undefined : `inset 0 0 0 1px ${c.ring}` }} />)}
        </div>
        <div role="radiogroup" aria-label={t("groups.icon")} className="flex flex-wrap gap-1.5">
          {GROUP_ICONS.map((n, i) => <button key={n} type="button" role="radio" aria-checked={i === icon} aria-label={t(`groups.icons.${n}`)} onClick={() => void setGroupLook(g.id, { color, icon: i })} className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg ${i === icon ? "bg-brand-100 text-brand-800" : "text-slate-600 hover:bg-slate-100"}`}><AppIcon n={n} /></button>)}
        </div>
        <Button type="submit" className="w-full">{t("common.save")}</Button>
      </form>
      <Suspense fallback={null}><GroupMembers g={g} /></Suspense>
    </Dialog>
  );
}

/** The creator can open the group to everyone in the course, or close it again. */
function OpenToggle({ g }: { g: Group }) {
  const { t } = useTranslation();
  const myPk = useLiveQuery(() => identity().then((i) => i.pk, () => ""), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!myPk || (g.owner && g.owner !== myPk) || (!g.owner && !g.open && g.joinedAt)) return null;
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
      <p className="text-slate-600">{g.open ? t("courseGroups.isOpen") : t("courseGroups.isPrivate")}</p>
      <Button variant="subtle" disabled={busy} onClick={async () => {
        if (g.open && !confirm(t("courseGroups.closeConfirm"))) return;
        setBusy(true); setErr("");
        try { await setGroupOpen(g, !g.open); } catch { setErr(t("courseGroups.notOwner")); } finally { setBusy(false); }
      }}>{g.open ? <><AppIcon n="lock" /> {t("courseGroups.close")}</> : <><AppIcon n="globe" /> {t("courseGroups.openIt")}</>}</Button>
      {err && <p className="text-red-600">{err}</p>}
    </div>
  );
}

function GroupAi({ g, courseName }: { g: Group; courseName: string }) {
  const { t } = useTranslation();
  const posts = useLiveQuery(() => db.posts.where("groupId").equals(g.id).filter((p) => !p.hidden).sortBy("createdAt"), [g.id]) ?? [];
  const mine = useLiveQuery(async () => (await db.courses.where("courseHash").equals(g.courseHash).first())?.id, [g.courseHash]);
  return (
    <Card className="space-y-3">
      <p className="text-sm text-slate-600">{posts.length ? t("chat.aiSub") : t("chat.groupEmpty")}</p>
      <AiChat scope={`group:${g.id}`} courseId={mine} about={`${t("chat.aiTitle")}: ${g.name} · ${courseName}`} contextLabel={t("chat.groupCtx", { n: posts.length })}
        context={groupContext(posts)} presets={t("chatPresets.group", { returnObjects: true }) as AiPreset[]}
        courseHash={g.courseHash} groupId={g.id} shareTitle={`${g.name} — AI`} />
    </Card>
  );
}
