import { SoloStart } from "./SoloStart";
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import { ShowMore, usePaged } from "./ShowMore";
import { PollFields, PollView } from "./Poll";
import { cleanPoll, type PollMeta } from "../social/polls";
import { SITE_URL, whatsappUrl } from "../social/share";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Attachment, type Post, type PostKind } from "../db/db";
import { createPost, subscribeCourse, upvote, verifyAsStaff } from "../social/nostr";
import { normaliseName } from "../moodle/roles";
import { saveToCloud, shareToCloud } from "../cloud";
import { AdSlot } from "../ads/AdSlot";
import { Alert, Button, Input, Select, Textarea, errMsg, formatDate } from "./ui";
import { Markdown } from "./Markdown";
import { SealedAttachment } from "./SealedAttachment";
import { staffStatus, type StaffStatus } from "../social/staffStatus";
import { ReportButton, canReport, useModeration } from "./ModerationUI";
import { MoreMenu } from "./MoreMenu";
import { EXAM_KINDS, MOEDS, SEMESTERS, byQuestion, compareExams, matchesExam, type ExamFilter, type ExamMeta } from "../social/exams";
import { AppIcon, StaffSeal } from "./ui/AppIcons";

const KINDS: PostKind[] = ["summary", "question", "answer", "solution", "discussion"];
const AD_EVERY = 8;
type Sort = "new" | "top";

interface Ctx {
  lang: string;
  isStaff: (n?: string) => boolean;
  /** Key-bound check for an author or a verifier (see social/staffKey). */
  staffOf: (claimedName: string | undefined, pubkey: string) => StaffStatus;
  myStaffName?: string;
  moderated?: (p: Post) => boolean;
  onInfo: (s: string) => void;
  onTag: (tag: string) => void;
  groupId?: string;
  courseHash: string;
}

/** Syllabus anchors from Moodle for this course: section names and assignment names. */
function useAnchors(courseHash: string) {
  return useLiveQuery(async () => {
    const ids = (await db.courses.where("courseHash").equals(courseHash).toArray()).map((c) => c.id);
    const units = (await db.sections.where("courseId").anyOf(ids).toArray()).map((s) => s.name).filter(Boolean);
    const assignments = (await db.assignments.where("courseId").anyOf(ids).sortBy("duedate")).map((a) => a.name);
    return { units: [...new Set(units)], assignments: [...new Set(assignments)] };
  }, [courseHash]) ?? { units: [], assignments: [] };
}

type StaffOf = Ctx["staffOf"];
/** A verification counts when it comes from a verified staff key, or from a staff name that has no registered key. */
const trustedVerifiers = (p: Post, staffOf: StaffOf) => Object.entries(p.staffVerifications ?? {}).filter(([pk, n]) => { const s = staffOf(n, pk); return s === "verified" || s === "name"; });
const verifiedCount = (p: Post, staffOf: StaffOf) => trustedVerifiers(p, staffOf).length;

/** `staffName` is set when I am teaching staff in this course (my Moodle full name). */
/** With `exams`, the feed shows only past exams and reconstructions, with their own filters and composer. */
const Clarify = lazy(() => import("./Clarify"));
/** `courseKey`: the course id shared by every semester (public course feeds only). */
export function Feed({ courseHash, courseKey, altKey, context, groupId, showAds = true, staffName, exams = false, courseId }: { /** The course page: with nothing here yet, it offers what one student can make alone. */ courseId?: string; courseHash: string; courseKey?: string; altKey?: string; context: string; groupId?: string; showAds?: boolean; staffName?: string; exams?: boolean }) {
  const { t, i18n } = useTranslation();
  const roster = useLiveQuery(() => getKV<string[]>(`roster.${courseHash}`, []), [courseHash]) ?? [];
  const staffKeys = useLiveQuery(() => getKV<Record<string, string>>(`roster.keys.${courseHash}`, {}), [courseHash]) ?? {};
  const isStaff = (name?: string) => !!name && roster.includes(normaliseName(name));
  const staffOf: StaffOf = (name, pk) => staffStatus(name, pk, roster, staffKeys, normaliseName);
  const [filter, setFilter] = useState<PostKind | "all">("all");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState<Sort>("new");
  const [examFilter, setExamFilter] = useState<ExamFilter>({});
  const [msg, setMsg] = useState("");
  const { enf, myLock } = useModeration();
  const showModerated = useLiveQuery(() => getKV<boolean>("moderation.showHidden", false), []) ?? false;
  const moderated = (p: Post) => enf.hiddenAuthors.has(p.author) || enf.hiddenEvents.has(p.id);
  const [earlier, setEarlier] = useState(false);
  const [clarify, setClarify] = useState(false);
  // Past exams always span every semester; the regular feed only when asked.
  const wide = !groupId && !!courseKey && (exams || earlier);
  const all = useLiveQuery(async () => {
    const keep = (p: Post) => !p.hidden && (groupId ? p.groupId === groupId : !p.groupId);
    const here = await db.posts.where("courseHash").equals(courseHash).filter(keep).toArray();
    if (!wide) return here;
    const other = await db.posts.where("courseKey").anyOf([courseKey!, altKey ?? courseKey!]).filter((p) => keep(p) && p.courseHash !== courseHash).toArray();
    return [...here, ...other];
  }, [courseHash, courseKey, altKey, groupId, wide]);
  const earlierCount = useLiveQuery(() => (courseKey && !groupId ? db.posts.where("courseKey").anyOf([courseKey, altKey ?? courseKey]).filter((p) => p.courseHash !== courseHash && !p.parentId && !p.hidden && p.kind !== "past_exam").count() : 0), [courseKey, altKey, courseHash, groupId]) ?? 0;

  useEffect(() => {
    let close: (() => void) | undefined;
    subscribeCourse(courseHash, groupId ? undefined : courseKey, { exams, groupId, altKey }).then((c) => (close = c)).catch((e) => console.warn(e));
    return () => close?.();
  }, [courseHash, courseKey, altKey, groupId, exams]);

  const replies = new Map<string, Post[]>();
  const visible = (all ?? []).filter((p) => showModerated || !moderated(p));
  for (const p of visible) if (p.parentId) replies.set(p.parentId, [...(replies.get(p.parentId) ?? []), p]);
  const top = visible
    .filter((p) => !p.parentId && (exams
      ? p.kind === "past_exam" && matchesExam(p.exam, examFilter, verifiedCount(p, staffOf) > 0)
      : p.kind !== "past_exam" && (filter === "all" || p.kind === filter)) && (!tag || p.tags.includes(tag)))
    .sort(sort === "new"
      ? exams ? (a, b) => compareExams(a.exam!, b.exam!) || b.createdAt - a.createdAt : (a, b) => b.createdAt - a.createdAt
      : (a, b) => verifiedCount(b, staffOf) - verifiedCount(a, staffOf) || b.upvotes - a.upvotes || (replies.get(b.id)?.length ?? 0) - (replies.get(a.id)?.length ?? 0) || b.createdAt - a.createdAt);
  const page = usePaged(top, 20, `${courseHash}|${groupId}|${filter}|${tag}|${sort}|${exams}`);

  const ctx: Ctx = { lang: i18n.language, isStaff, staffOf, myStaffName: staffName, onInfo: setMsg, onTag: setTag, groupId, courseHash, moderated };
  const chip = (active: boolean) => `rounded-full px-3 py-1 text-xs ${active ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`;

  return (
    <div className="space-y-4">
      {myLock ? <Alert tone="error"><AppIcon n="ban" /> {t("mod.composerLocked")}</Alert> : <Composer courseHash={courseHash} courseKey={courseKey} groupId={groupId} staffName={staffName} exams={exams} />}
      {!groupId && <p className="text-xs text-slate-500">{t("feed.publicNote")}</p>}
      {staffName && !groupId && !exams && <button type="button" className="act" onClick={() => setClarify(true)}><AppIcon n="megaphone" /> {t("clarify.button")}</button>}
      {clarify && <Suspense fallback={null}><Clarify posts={visible} names={[...new Set(visible.flatMap((p) => (p.authorName ? [p.authorName] : [])))]} isVerified={(p) => staffOf(p.staffClaim, p.author) === "verified" || trustedVerifiers(p, staffOf).length > 0} onClose={() => setClarify(false)} /></Suspense>}
      {exams && courseKey && <p className="text-xs text-slate-500"><AppIcon n="calendar" /> {t("semesters.examsNote")}</p>}
      {!exams && !groupId && courseKey && (earlierCount > 0 || earlier) && (
        <label className="flex w-fit items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
          <input type="checkbox" checked={earlier} onChange={(e) => setEarlier(e.target.checked)} /> <AppIcon n="calendar" /> {t("semesters.showEarlier", { n: earlierCount })}
        </label>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {exams ? <ExamFilters value={examFilter} onChange={setExamFilter} years={[...new Set((all ?? []).flatMap((p) => (p.exam ? [p.exam.year] : [])))].sort((a, b) => b - a)} /> : (["all", ...KINDS] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={chip(filter === k)}>{k === "all" ? t("feed.all") : t(`feed.kind.${k}`)}</button>
        ))}
        <span className="ms-auto flex gap-1">
          {(["new", "top"] as const).map((s) => <button key={s} onClick={() => setSort(s)} className={chip(sort === s)}>{t(`feed.sort.${s}`)}</button>)}
        </span>
      </div>
      {tag && (
        <div className="flex items-center gap-2 text-sm">
          <span>{t("feed.filteredBy")}</span>
          <span className="rounded bg-slate-100 px-2">#{tag}</span>
          <button className="act" onClick={() => setTag("")}>{t("feed.clearFilter")}</button>
        </div>
      )}
      {msg && <Alert tone="info">{msg}</Alert>}
      {top.length === 0 ? courseId && !tag && filter === "all" ? (
        <SoloStart courseId={courseId} icon={exams ? "layers" : "sparkles"} text={t(exams ? "solo.exams" : "solo.course")}>
          <button type="button" className="act" onClick={() => document.querySelector<HTMLElement>("[data-compose]")?.click()}><AppIcon n="write" /> {t(exams ? "share.firstExam" : "share.firstPost")}</button>
          <a href={whatsappUrl(t("share.courseText", { course: context, url: SITE_URL }))} target="_blank" rel="noopener noreferrer" className="act"><AppIcon n="chat" /> {t("share.inviteClass")}</a>
        </SoloStart>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <span className="animate-float text-4xl" aria-hidden>{exams ? <AppIcon n="layers" /> : <AppIcon n="chat" />}</span>
          <p className="text-sm text-slate-500">{exams ? t("exams.empty") : t("feed.empty")}</p>
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            <button type="button" className="min-h-9 rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800"
              onClick={() => document.querySelector<HTMLElement>("[data-compose], form textarea")?.[document.querySelector("[data-compose]") ? "click" : "focus"]()}>
              <AppIcon n="write" /> {exams ? t("share.firstExam") : t("share.firstPost")}
            </button>
            {!groupId && (
              <a href={whatsappUrl(t("share.courseText", { course: context, url: SITE_URL }))} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-emerald-800 hover:bg-slate-50"><AppIcon n="chat" /> {t("share.inviteClass")}</a>
            )}
          </div>
        </div>
      ) : (
        <>
        <ul className="space-y-3">
          {page.shown.map((p, i) => (
            <Fragment key={p.id}>
              <li><PostCard post={p} replies={replies.get(p.id) ?? []} ctx={ctx} /></li>
              {showAds && (i + 1) % AD_EVERY === 0 && <li><AdSlot context={context} seed={i} /></li>}
            </Fragment>
          ))}
        </ul>
        <ShowMore rest={page.rest} onMore={page.more} />
        </>
      )}
    </div>
  );
}

/** Attach files: each is uploaded to the author's cloud right away and posted as a view link. */
function AttachButton({ files, setFiles, groupId }: { files: Attachment[]; setFiles: (f: Attachment[]) => void; groupId?: string }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  // In a study group, files are encrypted before they leave the device unless the author turns it off.
  const [seal, setSeal] = useState(!!groupId);
  const [note, setNote] = useState("");
  const [again, setAgain] = useState<File[]>([]); // waiting for Dropbox to be connected again

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    if (!seal && (groupId || !(await getKV<boolean>("privacy.linkAck", false)))) { setPendingFiles([...list]); return; }
    await upload([...list]);
  }

  async function upload(list: File[]) {
    setBusy(true); setErr(""); setNote(""); setAgain([]);
    const added: Attachment[] = [];
    try {
      for (const f of list.slice(0, 5 - files.length)) {
        if (!seal) { added.push(await shareToCloud(f)); continue; }
        const { sealFile, SEALED_LIMIT, SEALED_WARN } = await import("../social/sealedFile");
        if (f.size > SEALED_LIMIT) throw new Error("TOO_BIG");
        if (f.size > SEALED_WARN) setNote(t("sealed.large"));
        const { blob, ref } = await sealFile(f);
        const rand = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");
        const up = await shareToCloud(new File([blob], `${rand}.hvenc`, { type: "application/octet-stream" }));
        added.push({ name: f.name, url: up.url, size: f.size, sealed: ref });
      }
    } catch (e) {
      const code = errMsg(e);
      if (code === "DROPBOX_SHARING_SCOPE") setAgain(list.slice(added.length));
      setErr({ NO_CLOUD: t("feed.attachNoCloud"), NO_SHARE: t("feed.attachNoShare"), TOO_BIG: t("feed.attachTooBig"), DROPBOX_SHARING_SCOPE: t("feed.dropboxScope"), CANCELLED: "" }[code] ?? code);
    } finally {
      setFiles([...files, ...added]);
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  // Dropbox connected before file links were allowed: connecting once more adds the permission.
  async function reconnect() {
    const files = again;
    try { await (await import("../cloud/dropbox")).dropbox.connect(); } catch (e) { if (errMsg(e) !== "CANCELLED") setErr(t("feed.dropboxFailed")); return; }
    await upload(files);
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" multiple hidden onChange={(e) => pick(e.target.files)} />
        <Button type="button" variant="subtle" className="!px-2 !py-1 text-xs" disabled={busy || files.length >= 5} onClick={() => input.current?.click()}>
          <AppIcon n="clip" /> {busy ? t("feed.attaching") : t("feed.attach")}
        </Button>
        {groupId && (
          <label className="flex items-center gap-1 text-xs text-slate-600" title={t("sealed.toggleHint")}>
            <input type="checkbox" checked={seal} onChange={(e) => setSeal(e.target.checked)} disabled={busy} /> <AppIcon n="lock" /> {t("sealed.toggle")}
          </label>
        )}
        {files.map((f) => (
          <span key={f.url} className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs">
            {f.sealed ? <><AppIcon n="lock" />{" "}</> : ""}{f.name}
            <button type="button" aria-label={t("feed.removeFile")} onClick={() => setFiles(files.filter((x) => x.url !== f.url))}><AppIcon n="x" /></button>
          </span>
        ))}
      </div>
      {pendingFiles && (
        <div role="alertdialog" className="animate-fade-up space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p><AppIcon n="link" /> {groupId ? t("sealed.plainInGroup") : t("feed.linkWarn")}</p>
          <div className="flex gap-2">
            <Button type="button" className="!py-1 text-xs" onClick={async () => { await setKV("privacy.linkAck", true); const l = pendingFiles; setPendingFiles(null); await upload(l); }}>{t("feed.linkWarnOk")}</Button>
            <Button type="button" variant="ghost" className="!py-1 text-xs" onClick={() => { setPendingFiles(null); if (input.current) input.current.value = ""; }}>{t("common.cancel")}</Button>
          </div>
        </div>
      )}
      {note && <p className="text-xs text-amber-700">{note}</p>}
      {files.length > 0 && <p className="text-xs text-slate-500">{files.every((x) => x.sealed) ? t("sealed.note") : groupId ? t("feed.groupFileNote") : t("feed.fileNote")}</p>}
      {err && <Alert tone="error">{err}</Alert>}
      {again.length > 0 && <Button type="button" variant="subtle" data-dropbox-again disabled={busy} className="text-xs" onClick={() => void reconnect()}>{t("feed.dropboxAgain")}</Button>}
    </div>
  );
}

function Composer({ courseHash, courseKey, groupId, staffName, exams = false }: { courseHash: string; courseKey?: string; groupId?: string; staffName?: string; exams?: boolean }) {
  const { t } = useTranslation();
  const anchors = useAnchors(courseHash);
  const [asStaff, setAsStaff] = useState(true);
  const [kind, setKind] = useState<PostKind>(exams ? "past_exam" : "question");
  const [exam, setExam] = useState<ExamMeta>(() => ({ year: new Date().getFullYear(), semester: "a", moed: "a", examKind: "reconstruction", hasOfficialSolution: false }));
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [unit, setUnit] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [err, setErr] = useState("");
  const [round, setRound] = useState(0); // remounts the attach button after a post, clearing its messages
  const [askPublic, setAskPublic] = useState(false);
  const [poll, setPoll] = useState<PollMeta | null>(null);
  const [writing, setWriting] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (writing) form.current?.querySelector("textarea")?.focus(); }, [writing]);

  async function submit(e?: React.FormEvent, acknowledged = false) {
    e?.preventDefault();
    if (!body.trim()) return;
    setErr("");
    const cleanedPoll = poll ? cleanPoll(poll) : undefined;
    if (poll && !cleanedPoll) { setErr(t("poll.invalid")); return; }
    if (!groupId && !acknowledged && !(await getKV<boolean>("privacy.publicAck", false))) { setAskPublic(true); return; }
    setAskPublic(false);
    try {
      const asStaffNow = !!staffName && asStaff;
      await createPost({ courseHash, courseKey, kind, title: title.trim() || undefined, body: body.trim(), tags: unit.trim() ? [unit.trim()] : [], authorName: (asStaffNow ? staffName : await getKV<string>("settings.displayName", "")) || undefined, groupId, staffName: asStaffNow ? staffName : undefined, attachments: files.length ? files : undefined, exam: kind === "past_exam" ? exam : undefined, poll: cleanedPoll });
      setTitle(""); setBody(""); setUnit(""); setFiles([]); setPoll(null); setRound((r) => r + 1); setWriting(false);
    } catch (e) { setErr(errMsg(e)); }
  }

  const hasAnchors = anchors.units.length + anchors.assignments.length > 0;
  if (!writing) return (
    <button type="button" data-compose onClick={() => setWriting(true)} className="card flex min-h-12 w-full items-center gap-2.5 rounded-2xl bg-white px-4 text-start text-sm text-slate-500 shadow-sm hover:text-slate-800">
      <AppIcon n="write" className="text-base" /> <span className="min-w-0 flex-1 truncate">{exams ? t("exams.composeOpen") : t(groupId ? "feed.composeGroup" : "feed.composeOpen")}</span>
    </button>
  );
  return (
    <form ref={form} onSubmit={submit} className="card space-y-2 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap gap-2">
        {!exams && (
          <Select value={kind} onChange={(e) => setKind(e.target.value as PostKind)} className="w-auto" aria-label={t("feed.composer")}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`feed.kind.${k}`)}</option>)}
          </Select>
        )}
        <Input placeholder={exams ? t("exams.titlePh") : t("feed.titlePh")} value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1" />
      </div>
      {exams && <ExamFields value={exam} onChange={setExam} />}
      <MdEditor rows={3} placeholder={exams ? t("exams.bodyPh") : t("feed.bodyPh")} value={body} onChange={setBody} />
      {staffName && (
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={asStaff} onChange={(e) => setAsStaff(e.target.checked)} />
          {t("roles.postAsStaff", { name: staffName })}
        </label>
      )}
      {!exams && (poll ? <PollFields value={poll} onChange={setPoll} /> : null)}
      {!exams && (
        <button type="button" className="act" onClick={() => setPoll(poll ? null : { options: ["", ""], multi: false, closesAt: null })}>
          <AppIcon n="chart" /> {poll ? t("poll.removePoll") : t("poll.addPoll")}
        </button>
      )}
      <AttachButton key={round} files={files} setFiles={setFiles} groupId={groupId} />
      <div className="flex gap-2">
        {hasAnchors ? (
          <Select value={unit} onChange={(e) => setUnit(e.target.value)} className="flex-1" aria-label={t("feed.anchor")}>
            <option value="">{t("feed.anchorNone")}</option>
            {anchors.units.length > 0 && <optgroup label={t("feed.anchorUnits")}>{anchors.units.map((u) => <option key={`u-${u}`} value={u}>{u}</option>)}</optgroup>}
            {anchors.assignments.length > 0 && <optgroup label={t("feed.anchorAssignments")}>{anchors.assignments.map((a) => <option key={`a-${a}`} value={a}>{a}</option>)}</optgroup>}
          </Select>
        ) : (
          <Input placeholder={t("feed.unitPh")} value={unit} onChange={(e) => setUnit(e.target.value)} className="flex-1" />
        )}
        <Button type="button" variant="ghost" onClick={() => { if (!body.trim() || confirm(t("feed.discard"))) { setBody(""); setTitle(""); setPoll(null); setFiles([]); setAskPublic(false); setErr(""); setWriting(false); } }}>{t("common.cancel")}</Button>
        <Button type="submit" disabled={!body.trim()}>{t("feed.post")}</Button>
      </div>
      {askPublic && (
        <div role="alertdialog" className="animate-fade-up space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold"><AppIcon n="globe" /> {t("feed.publicWarnTitle")}</p>
          <p>{t("feed.publicWarn")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="!py-1 text-xs" onClick={async () => { await setKV("privacy.publicAck", true); await submit(undefined, true); }}>{t("feed.publicWarnOk")}</Button>
            <Button type="button" variant="ghost" className="!py-1 text-xs" onClick={() => setAskPublic(false)}>{t("common.cancel")}</Button>
          </div>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
    </form>
  );
}

function ReplyComposer({ parent, ctx, onDone }: { parent: Post; ctx: Ctx; onDone: () => void }) {
  const { t } = useTranslation();
  const [body, setBody] = useState("");
  const [q, setQ] = useState(0);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    try {
      const staff = ctx.myStaffName;
      await createPost({ courseHash: parent.courseHash, courseKey: parent.courseKey, kind: "answer", body: body.trim(), tags: parent.tags, authorName: staff || (await getKV<string>("settings.displayName", "")) || undefined, groupId: ctx.groupId, staffName: staff, parentId: parent.id, attachments: files.length ? files : undefined, questionNo: parent.exam && q ? q : undefined });
      setBody(""); setFiles([]); onDone();
    } catch (e) { setErr(errMsg(e)); }
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      {parent.exam && (
        <Select value={q} onChange={(e) => setQ(Number(e.target.value))} className="w-auto text-xs" aria-label={t("exams.aboutQuestion")}>
          <option value={0}>{t("exams.general")}</option>
          {Array.from({ length: parent.exam.questions ?? 10 }, (_, i) => <option key={i + 1} value={i + 1}>{t("exams.question", { n: i + 1 })}</option>)}
        </Select>
      )}
      <MdEditor rows={2} placeholder={t("feed.replyPh")} value={body} onChange={setBody} />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <AttachButton files={files} setFiles={setFiles} groupId={ctx.groupId} />
        <Button type="submit" className="!py-1 text-xs" disabled={!body.trim()}>{t("feed.sendReply")}</Button>
      </div>
      {err && <Alert tone="error">{err}</Alert>}
    </form>
  );
}

function PostCard({ post, replies, ctx, nested = false }: { post: Post; replies: Post[]; ctx: Ctx; nested?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const authorStatus = ctx.staffOf(post.staffClaim, post.author);
  const verifiers = trustedVerifiers(post, ctx.staffOf).map(([pk, n]) => ({ n, signed: ctx.staffOf(n, pk) === "verified" }));
  const iVerified = !!ctx.myStaffName && Object.values(post.staffVerifications ?? {}).includes(ctx.myStaffName);
  const answered = replies.some((r) => verifiedCount(r, ctx.staffOf) > 0);
  const sortedReplies = replies.slice().sort((a, b) => verifiedCount(b, ctx.staffOf) - verifiedCount(a, ctx.staffOf) || b.upvotes - a.upvotes || a.createdAt - b.createdAt);
  const small = "!px-2 !py-1 text-xs";
  const [reporting, setReporting] = useState(false);

  return (
    <article className={`rounded-xl border bg-white ${nested ? "p-3" : "p-4"} ${verifiers.length ? "border-emerald-300" : "border-slate-200"}`}>
      <header className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {!nested && <span className="rounded bg-brand-50 px-1.5 py-0.5 font-medium text-brand-700">{t(`feed.kind.${post.kind}`)}</span>}
        {!nested && post.courseHash !== ctx.courseHash && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800" title={t("semesters.earlierHint")}><AppIcon n="calendar" /> {t("semesters.earlier")}</span>}
        <span>{post.authorName || `${t("feed.anonymous")} ${post.author.slice(0, 6)}`}</span>
        {authorStatus === "verified" && <span className="rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-800" title={t("staffKey.verifiedHint")}><StaffSeal /> {t("roles.staffBadge")}<span className="sr-only">, {t("staffKey.verifiedHint")}</span></span>}
        {authorStatus === "name" && <span className="rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-800" title={t("roles.staffBadgeHint")}><AppIcon n="cap" /> {t("roles.staffBadge")}</span>}
        {authorStatus === "impostor" && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800" title={t("staffKey.impostorHint")}><AppIcon n="alert" /> {t("staffKey.impostor")}</span>}
        <span>·</span>
        <time>{formatDate(post.createdAt * 1000, ctx.lang)}</time>
        {!nested && post.tags.map((tag) => <button key={tag} onClick={() => ctx.onTag(tag)} className="rounded bg-slate-100 px-1.5 hover:bg-slate-200">#{tag}</button>)}
        {post.pending && <span className="text-amber-700">{t("feed.pending")}</span>}
        {!nested && post.kind === "question" && answered && <span className="rounded bg-emerald-100 px-1.5 font-medium text-emerald-800"><AppIcon n="check" /> {t("feed.answered")}</span>}
      </header>
      {ctx.moderated?.(post) && <div className="mb-1 rounded bg-red-50 px-2 py-0.5 text-xs text-red-800"><AppIcon n="shield" /> {t("mod.removedByOwner")}</div>}
      {verifiers.length > 0 && <div className="mb-1 text-xs font-medium text-emerald-700"><AppIcon n="check" /> {t("roles.verifiedBy", { names: "" })}{verifiers.map((v, i) => <span key={i}>{i > 0 && ", "}{v.n}{v.signed && <>{" "}<StaffSeal label={t("staffKey.verifiedHint")} /></>}</span>)}</div>}
      {post.exam && <ExamChips exam={post.exam} />}
      {post.title && <h3 className="font-semibold">{post.title}</h3>}
      <Markdown text={post.body} className="text-sm text-slate-800" />
      {post.poll && <PollView post={post} />}
      {post.attachments?.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {post.attachments.map((a) => a.sealed ? (
            <li key={a.url}><SealedAttachment a={{ ...a, sealed: a.sealed }} /></li>
          ) : (
            <li key={a.url}>
              <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-brand-700 hover:bg-slate-50">
                <AppIcon n="clip" /> <bdi>{a.name}</bdi>{a.size ? <span dir="ltr">· {formatSize(a.size)}</span> : null} <span dir="ltr" className="text-slate-400">({new URL(a.url).hostname})</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <footer className="mt-2 flex flex-wrap gap-1">
        <Button variant={post.votedByMe ? "primary" : "subtle"} className={small} onClick={() => upvote(post)}><AppIcon n="chevron" className="rotate-180" /> {t("feed.upvote")} {post.upvotes > 0 && post.upvotes}</Button>
        {!nested && (
          <Button variant="subtle" className={small} onClick={() => setOpen(!open)} aria-expanded={open}>
            <AppIcon n="chat" /> {replies.length ? t("feed.replies", { count: replies.length }) : t("feed.reply")}
          </Button>
        )}
        {ctx.myStaffName && !iVerified && (nested || post.kind === "answer" || post.kind === "solution" || post.kind === "summary" || post.kind === "past_exam") && (
          <Button variant="subtle" className={small} onClick={() => verifyAsStaff(post, ctx.myStaffName!)}><AppIcon n="check" /> {t("roles.markVerified")}</Button>
        )}
        <MoreMenu icon small label={t("feed.actions")} className="ms-auto" items={[
          ...(nested ? [] : [{ icon: "cloud" as const, label: t("cloud.save"), onClick: () => void (async () => {
            const text = [`# ${post.title ?? ""}`, post.body, ...sortedReplies.map((r) => `---\n**${r.authorName ?? t("feed.anonymous")}:** ${r.body}`)].join("\n\n");
            try { const where = await saveToCloud(post.title ?? post.id.slice(0, 8), text); ctx.onInfo(t("cloud.savedTo", { name: where })); }
            catch (e) { ctx.onInfo(errMsg(e) === "NO_CLOUD" ? t("cloud.noCloud") : errMsg(e)); }
          })() }]),
          { icon: "eyeOff", label: t("feed.hide"), onClick: () => void db.posts.update(post.id, { hidden: true }) },
          { icon: "ban", label: t("feed.block"), onClick: () => void (async () => {
            const list = await getKV<string[]>("moderation.blockedAuthors", []);
            await setKV("moderation.blockedAuthors", [...new Set([...list, post.author])]);
            await db.posts.where("courseHash").equals(post.courseHash).filter((p) => p.author === post.author).modify({ hidden: true });
          })() },
          ...(canReport ? [{ icon: "flag" as const, label: t("mod.report"), danger: true, onClick: () => setReporting(true) }] : []),
        ]} />
        {reporting && <ReportButton now onClosed={() => setReporting(false)} targetType={ctx.groupId ? "group_message" : nested ? "reply" : "post"} targetPubkey={post.author} eventId={post.id} courseHash={post.courseHash} excerpt={`${post.title ? `${post.title}\n` : ""}${post.body}`.slice(0, 280)} inGroup={!!ctx.groupId} />}
      </footer>
      {!nested && open && (
        <div className="mt-3 space-y-2 border-s-2 border-slate-100 ps-3">
          {post.exam
            ? byQuestion(sortedReplies).map(([n, rs]) => (
              <section key={n} className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-600">{n ? t("exams.question", { n }) : t("exams.general")}</h4>
                {rs.map((r) => <PostCard key={r.id} post={r} replies={[]} ctx={ctx} nested />)}
              </section>
            ))
            : sortedReplies.map((r) => <PostCard key={r.id} post={r} replies={[]} ctx={ctx} nested />)}
          <ReplyComposer parent={post} ctx={ctx} onDone={() => setOpen(true)} />
        </div>
      )}
    </article>
  );
}

function formatSize(n: number) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Text box with a small toolbar and a preview of how the post will look (Markdown, math, code). */
function MdEditor({ value, onChange, rows, placeholder }: { value: string; onChange: (v: string) => void; rows: number; placeholder: string }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const wrap = (before: string, after = before, sample = "") => {
    const el = ref.current;
    if (!el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    const mid = value.slice(a, b) || sample;
    onChange(value.slice(0, a) + before + mid + after + value.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + before.length, a + before.length + mid.length); });
  };
  const tools: [string, string, () => void][] = [
    ["B", t("md.bold"), () => wrap("**", "**", t("md.sample"))],
    ["</>", t("md.code"), () => wrap("`", "`", "x")],
    ["∑", t("md.math"), () => wrap("$", "$", "x^2")],
    ["{ }", t("md.codeBlock"), () => wrap("\n```\n", "\n```\n", "code")],
  ];
  return (
    <div className="rounded-lg border border-slate-300 bg-white">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-2 py-1 text-xs">
        {!preview && tools.map(([label, title, fn]) => (
          <button key={label} type="button" onClick={fn} title={title} aria-label={title} className="rounded px-1.5 py-0.5 font-mono text-slate-600 hover:bg-slate-100" dir="ltr">{label}</button>
        ))}
        <button type="button" onClick={() => setPreview(!preview)} aria-pressed={preview} className="act ms-auto">{preview ? <><AppIcon n="pencil" /> {t("md.write")}</> : <><AppIcon n="eye" /> {t("md.preview")}</>}</button>
      </div>
      {preview
        ? <div className="min-h-16 px-3 py-2">{value.trim() ? <Markdown text={value} /> : <span className="text-sm text-slate-400">{t("md.nothing")}</span>}</div>
        : <Textarea ref={ref} rows={rows} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="!rounded-none !border-0 !ring-0" />}
    </div>
  );
}

function ExamFields({ value, onChange }: { value: ExamMeta; onChange: (v: ExamMeta) => void }) {
  const { t } = useTranslation();
  const set = (p: Partial<ExamMeta>) => onChange({ ...value, ...p });
  const now = new Date().getFullYear();
  return (
    <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-4">
      <Select value={value.examKind} onChange={(e) => set({ examKind: e.target.value as ExamMeta["examKind"] })} aria-label={t("exams.kindLabel")}>
        {EXAM_KINDS.map((k) => <option key={k} value={k}>{t(`exams.kind.${k}`)}</option>)}
      </Select>
      <Select value={value.year} onChange={(e) => set({ year: Number(e.target.value) })} aria-label={t("exams.year")}>
        {Array.from({ length: 15 }, (_, i) => now - i).map((y) => <option key={y} value={y}>{y}</option>)}
      </Select>
      <Select value={value.semester} onChange={(e) => set({ semester: e.target.value as ExamMeta["semester"] })} aria-label={t("exams.semesterLabel")}>
        {SEMESTERS.map((k) => <option key={k} value={k}>{t(`exams.semester.${k}`)}</option>)}
      </Select>
      <Select value={value.moed} onChange={(e) => set({ moed: e.target.value as ExamMeta["moed"] })} aria-label={t("exams.moedLabel")}>
        {MOEDS.map((k) => <option key={k} value={k}>{t(`exams.moed.${k}`)}</option>)}
      </Select>
      <Input placeholder={t("exams.lecturer")} value={value.lecturer ?? ""} onChange={(e) => set({ lecturer: e.target.value || undefined })} className="col-span-2" />
      <Input type="number" min={1} max={30} placeholder={t("exams.questions")} value={value.questions ?? ""} onChange={(e) => set({ questions: Number(e.target.value) || undefined })} aria-label={t("exams.questions")} />
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={value.hasOfficialSolution} onChange={(e) => set({ hasOfficialSolution: e.target.checked })} />{t("exams.hasSolution")}</label>
    </div>
  );
}

function ExamChips({ exam }: { exam: ExamMeta }) {
  const { t } = useTranslation();
  const c = "rounded bg-slate-100 px-1.5 py-0.5";
  return (
    <div className="mb-1 flex flex-wrap gap-1 text-xs text-slate-700">
      <span className={`${c} font-semibold`}>{t(`exams.kind.${exam.examKind}`)}</span>
      <span className={c}>{exam.year}</span>
      <span className={c}>{t(`exams.semester.${exam.semester}`)}</span>
      <span className={c}>{t(`exams.moed.${exam.moed}`)}</span>
      {exam.lecturer && <span className={c}><bdi>{exam.lecturer}</bdi></span>}
      {exam.hasOfficialSolution && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800"><AppIcon n="check" /> {t("exams.hasSolution")}</span>}
    </div>
  );
}

function ExamFilters({ value, onChange, years }: { value: ExamFilter; onChange: (v: ExamFilter) => void; years: number[] }) {
  const { t } = useTranslation();
  const cls = "!w-auto !py-1 text-xs";
  return (
    <div className="flex flex-1 flex-wrap items-center gap-1">
      <Select className={cls} value={value.year ?? ""} onChange={(e) => onChange({ ...value, year: Number(e.target.value) || undefined })} aria-label={t("exams.year")}>
        <option value="">{t("exams.anyYear")}</option>
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </Select>
      <Select className={cls} value={value.semester ?? ""} onChange={(e) => onChange({ ...value, semester: (e.target.value || undefined) as ExamFilter["semester"] })} aria-label={t("exams.semesterLabel")}>
        <option value="">{t("exams.anySemester")}</option>
        {SEMESTERS.map((k) => <option key={k} value={k}>{t(`exams.semester.${k}`)}</option>)}
      </Select>
      <Select className={cls} value={value.moed ?? ""} onChange={(e) => onChange({ ...value, moed: (e.target.value || undefined) as ExamFilter["moed"] })} aria-label={t("exams.moedLabel")}>
        <option value="">{t("exams.anyMoed")}</option>
        {MOEDS.map((k) => <option key={k} value={k}>{t(`exams.moed.${k}`)}</option>)}
      </Select>
      <Select className={cls} value={value.examKind ?? ""} onChange={(e) => onChange({ ...value, examKind: (e.target.value || undefined) as ExamFilter["examKind"] })} aria-label={t("exams.kindLabel")}>
        <option value="">{t("exams.anyKind")}</option>
        {EXAM_KINDS.map((k) => <option key={k} value={k}>{t(`exams.kind.${k}`)}</option>)}
      </Select>
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!value.staffVerified} onChange={(e) => onChange({ ...value, staffVerified: e.target.checked || undefined })} /><AppIcon n="cap" /><AppIcon n="checkCircle" /> {t("exams.staffVerified")}</label>
    </div>
  );
}
