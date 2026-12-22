import { courseName } from "../courses/prefs";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "../components/useFocusTrap";
import { GROUP_COLORS, GROUP_ICONS, lookOf, setGroupLook, useGroupLooks } from "../social/groupLook";
import { whatsappUrl } from "../social/share";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import QRCode from "qrcode";
import { db, type Group } from "../db/db";
import { createGroup, inviteLink, leaveGroup } from "../social/groups";
import { setGroupOpen } from "../social/openGroups";
import { identity } from "../social/nostr";
import { OpenChoice } from "../components/CourseGroups";
import { useModeration } from "../components/ModerationUI";
import { Feed } from "../components/Feed";
import { GroupBoard } from "../components/GroupBoard";
import { StudyRoomCard } from "../components/StudyRoom";
import { AiChat, type AiPreset } from "../components/AiChat";
import { groupContext } from "../components/aiContext";
import { Alert, Button, Card, Field, Input, Select, Tabs, PageTitle } from "../components/ui";
import { go } from "../components/hooks";
import { isDemo } from "../demo/mode";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";

export function GroupsPage({ groupId }: { groupId?: string }) {
  const { t } = useTranslation();
  // Rooms for two live inside their assignment; one whose assignment isn't here is listed, so it can be opened or left.
  const groups = useLiveQuery(async () => {
    const all = await db.groups.toArray();
    if (!all.some((g) => g.pair)) return all;
    const here = new Set((await db.assignments.toArray()).map((a) => a.assignId));
    return all.filter((g) => !g.pair || !here.has(g.pair.a));
  }, []);
  const courses = useLiveQuery(() => db.courses.toArray(), []);
  const looks = useGroupLooks();
  const activity = useLiveQuery(async () => {
    const out: Record<string, { posts: number; last: number }> = {};
    await db.posts.filter((p) => !!p.groupId && !p.hidden).each((p) => {
      const a = (out[p.groupId!] ??= { posts: 0, last: 0 });
      a.posts++; a.last = Math.max(a.last, p.createdAt);
    });
    return out;
  }, []) ?? {};
  const [creating, setCreating] = useState(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("new") === "1");
  const { myLock } = useModeration();
  const current = groups?.find((g) => g.id === groupId);

  if (current) return <GroupView g={current} courseName={courseName(courses?.find((c) => c.courseHash === current.courseHash))} />;

  const newBtn = <Button onClick={() => setCreating(true)} disabled={!!myLock}><AppIcon n="plus" /> {t("groups.new")}</Button>;
  return (
    <div className="space-y-5">
      <div data-tour="groups" className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <PageTitle n="users" tone="teal">{t("groups.title")}</PageTitle>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">{t("groups.intro")}</p>
        </div>
        {newBtn}
      </div>
      {myLock && <Alert tone="error"><AppIcon n="ban" /> {t("groups.locked")}</Alert>}
      {!groups?.length ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-12 text-center">
          <IconBadge n="users" tone="teal" size={56} />
          <p className="max-w-sm text-sm text-slate-500">{t("groups.empty")}</p>
          {newBtn}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((g, i) => {
            const c = courses?.find((x) => x.courseHash === g.courseHash);
            const l = lookOf(g.id, looks);
            const a = activity[g.id];
            return (
              <li key={g.id} style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }} className="animate-fade-up">
                <a href={`#/groups/${g.id}`} className="lift group flex h-full flex-col gap-3 rounded-2xl border bg-white p-4 shadow-sm transition" style={{ borderColor: l.color.ring }}>
                  <div className="flex items-start gap-3">
                    <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl" style={{ background: l.color.bg, boxShadow: `inset 0 0 0 1px ${l.color.ring}` }}><AppIcon n={l.icon} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-900 group-hover:text-brand-700">{g.name}</div>
                      <div className="truncate text-xs" style={{ color: l.color.ink }}>{courseName(c)}</div>
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5">{g.open ? <><AppIcon n="globe" /> {t("courseGroups.openBadge")}</> : <><AppIcon n="lock" /> {t("courseGroups.privateBadge")}</>}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5"><AppIcon n="chat" /> {a ? t("groups.posts", { count: a.posts }) : t("groups.quiet")}</span>
                  </div>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {creating && !myLock && <CreateGroupDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateGroupDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const [name, setName] = useState("");
  const [courseHash, setCourseHash] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [color, setColor] = useState(0);
  const [icon, setIcon] = useState(0);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const c = GROUP_COLORS[color];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="new-group-title" className="max-h-[92dvh] w-full max-w-lg animate-pop overflow-y-auto rounded-t-3xl bg-white shadow-xl sm:rounded-3xl">
        <div className="flex items-center gap-3 p-5 pb-3" style={{ background: `linear-gradient(to bottom, ${c.bg}, transparent)` }}>
          <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm" style={{ boxShadow: `inset 0 0 0 1px ${c.ring}` }}><AppIcon n={GROUP_ICONS[icon]} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="new-group-title" className="text-lg font-bold text-slate-900">{t("groups.new")}</h2>
            <span className="pill-ok mt-1 inline-block rounded-full border px-2 py-0.5 text-xs font-medium"><AppIcon n="lock" /> {t("groups.encryptedPill")}</span>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>
        </div>
        <form className="space-y-4 p-5 pt-2" onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || !courseHash || busy) return;
          setBusy(true);
          try {
            const g = await createGroup(name.trim(), courseHash, isOpen);
            await setGroupLook(g.id, { color, icon });
            onClose(); go(`groups/${g.id}`);
          } finally { setBusy(false); }
        }}>
          <Field label={t("groups.name")}><Input required autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("groups.namePh")} /></Field>
          <Field label={t("groups.course")}>
            <Select required value={courseHash} onChange={(e) => setCourseHash(e.target.value)}>
              <option value="">{t("groups.pickCourse")}</option>
              {courses.map((x) => <option key={x.id} value={x.courseHash}>{courseName(x)}</option>)}
            </Select>
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-slate-700">{t("groups.look")}</legend>
            <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t("groups.color")}>
              {GROUP_COLORS.map((x, i) => (
                <button key={x.id} type="button" role="radio" aria-checked={color === i} aria-label={t(`groups.colors.${x.id}`)} onClick={() => setColor(i)}
                  className={`h-8 w-8 rounded-full border transition ${color === i ? "scale-110" : "hover:scale-105"}`}
                  style={{ background: x.bg, borderColor: x.ring, outline: color === i ? `2px solid ${x.ink}` : "none", outlineOffset: 2 }} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("groups.icon")}>
              {GROUP_ICONS.map((x, i) => (
                <button key={x} type="button" role="radio" aria-checked={icon === i} aria-label={t(`groups.icons.${x}`)} onClick={() => setIcon(i)}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl text-lg transition ${icon === i ? "bg-brand-50 ring-1 ring-brand-300" : "hover:bg-slate-100"}`}><AppIcon n={x} /></button>
              ))}
            </div>
          </fieldset>
          <OpenChoice value={isOpen} onChange={setIsOpen} />
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={busy || !name.trim() || !courseHash}>{busy ? t("common.loading") : t("groups.create")}</Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

function GroupView({ g, courseName }: { g: Group; courseName: string }) {
  const { t } = useTranslation();
  const staffName = useLiveQuery(async () => {
    const c = await db.courses.where("courseHash").equals(g.courseHash).first();
    if (c?.role !== "staff") return undefined;
    return (await db.accounts.get(c.accountId))?.fullname;
  }, [g.courseHash]);
  const link = inviteLink(g);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const course = useLiveQuery(() => db.courses.where("courseHash").equals(g.courseHash).first(), [g.courseHash]);
  const look = lookOf(g.id, useGroupLooks());
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 440, color: { dark: "#1e3a5f", light: "#ffffff" } }).then(setQr); }, [link]);
  const canShare = typeof navigator !== "undefined" && !!navigator.share;
  const [view, setView] = useState<"feed" | "board">(() => (new URLSearchParams(location.hash.split("?")[1] ?? "").get("tab") === "board" ? "board" : "feed"));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-3">
        <a href="#/groups" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><span className="ltr:hidden" aria-hidden>→</span><span className="rtl:hidden" aria-hidden>←</span>{t("common.back")}</a>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-4" style={{ background: `linear-gradient(to bottom, ${look.color.bg}, transparent)`, borderColor: look.color.ring }}>
          <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm" style={{ boxShadow: `inset 0 0 0 1px ${look.color.ring}` }}><AppIcon n={look.icon} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-2xl font-bold text-slate-900">{g.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
              {course && <span className="font-medium" style={{ color: look.color.ink }}>{courseName}</span>}
              <span className="pill-ok rounded-full border px-2 py-0.5 font-medium"><AppIcon n="lock" /> {t("groups.encryptedPill")}</span>
              <span className="pill-quiet rounded-full border px-2 py-0.5">{g.open ? <><AppIcon n="globe" /> {t("courseGroups.openBadge")}</> : t("courseGroups.privateBadge")}</span>
            </div>
          </div>
          <Button variant="subtle" className="w-full sm:w-auto lg:hidden" onClick={() => {
            if (canShare) navigator.share({ title: g.name, text: t("groups.shareText", { name: g.name, course: courseName }), url: link }).catch(() => {});
            else document.getElementById("invite")?.scrollIntoView({ behavior: "smooth" });
          }}><AppIcon n="send" /> {t("groups.inviteFriends")}</Button>
        </div>
        {isDemo() && <Alert tone="warn"><AppIcon n="flask" /> {t("groups.demoOffline")}</Alert>}
        <StudyRoomCard group={g} staffName={staffName} />
        <GroupAi g={g} courseName={courseName} />
        <Tabs value={view} onChange={setView} items={[{ id: "feed", icon: "chat", label: t("kanban.feedTab") }, { id: "board", icon: "layers", label: t("kanban.title") }]} />
        {view === "board" ? <GroupBoard g={g} /> : <Feed courseHash={g.courseHash} groupId={g.id} context={courseName} showAds={false} staffName={staffName} />}
      </div>
      <div id="invite" className="scroll-mt-20"><Card className="h-fit space-y-3 lg:sticky lg:top-20">
        <h2 className="font-semibold"><AppIcon n="send" /> {t("groups.invite")}</h2>
        {isDemo() ? <Alert tone="warn">{t("groups.demoNoInvite")}</Alert> : <>
        <p className="text-xs text-slate-500">{t("groups.inviteHow")}</p>
        {qr && <div className="mx-auto w-fit animate-pop rounded-2xl bg-white p-3 ring-1" style={{ ["--tw-ring-color" as string]: look.color.ring }}><img src={qr} alt={t("groups.invite")} width={200} height={200} className="rounded-lg" /></div>}
        <div className="grid gap-2">
          {canShare && (
            <Button onClick={() => navigator.share({ title: g.name, text: t("groups.shareText", { name: g.name, course: courseName }), url: link }).catch(() => {})}>
              <AppIcon n="upload" /> {t("groups.share")}
            </Button>
          )}
          <Button variant="subtle" onClick={() => {
            // The link carries the group key: say so before it goes to a chat with other people in it.
            if (confirm(t("share.groupWarn"))) window.open(whatsappUrl(`${t("groups.shareText", { name: g.name, course: courseName })} ${link}`), "_blank", "noopener,noreferrer");
          }}><AppIcon n="chat" /> {t("share.whatsappGroup")}</Button>
          <Button variant={canShare ? "subtle" : "primary"} onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <><AppIcon n="check" /> {t("common.copied")}</> : <><AppIcon n="link" /> {t("groups.copyLink")}</>}
          </Button>
        </div>
        <p className="text-xs text-slate-500">{t("groups.inviteNote")}</p>
        <OpenToggle g={g} />
        </>}
        <button type="button" className="w-full rounded-lg py-1.5 text-xs text-red-600 transition hover:bg-red-50" onClick={async () => { if (confirm(t("groups.leaveConfirm"))) { await leaveGroup(g.id); go("groups"); } }}>
          <AppIcon n="logout" /> {t("groups.leave")}
        </button>
      </Card></div>
    </div>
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
    <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-xs">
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
  return (
    <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4">
        <span className="text-2xl" aria-hidden><AppIcon n="sparkles" /></span>
        <span className="flex-1"><span className="block font-semibold">{t("chat.aiTitle")}</span><span className="block text-xs text-slate-500">{t("chat.aiSub")}</span></span>
        <span aria-hidden className="text-slate-400 transition group-open:rotate-180"><AppIcon n="chevron" /></span>
      </summary>
      <div className="border-t border-slate-100 p-3">
        {!posts.length && <p className="mb-2 text-xs text-slate-500">{t("chat.groupEmpty")}</p>}
        <AiChat scope={`group:${g.id}`} about={`${t("chat.aiTitle")}: ${g.name} · ${courseName}`} contextLabel={t("chat.groupCtx", { n: posts.length })}
          context={groupContext(posts)} presets={t("chatPresets.group", { returnObjects: true }) as AiPreset[]}
          courseHash={g.courseHash} groupId={g.id} shareTitle={`${g.name} — AI`} />
      </div>
    </details>
  );
}
