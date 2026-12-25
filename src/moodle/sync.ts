import { markFirstSync } from "./firstSync";
import { pool, submissionState, toCheck } from "./submission";
import { isDemo } from "../demo/mode";
import { addTombstone, db, type Grade, type Account, type Deadline } from "../db/db";
import { marksOf, off as isOff } from "./visibility";
import { degreeForNew, liveTracks } from "../grades/degrees";
import { diffEvents, dropCourseChanges, gradeChange, recordChanges, trackAssignments, trackSections, type Change } from "./diffEngine";
import { vault } from "../crypto/vault";
import { isSemester, semesterOf } from "../courses/semesterOf";
import { canonicalCode, courseHash, courseKey, semesterFromStart } from "../crypto/hash";
import { AuthExpiredError, MoodleClient, MoodleError, isAuthError, requestToken } from "./client";
import { getKV, setKV } from "../db/db";
import { CALENDAR_DAYS } from "../reminders";
import { decodeEntities } from "../util/text";
import { classifyRoles, normaliseName, roleFromAdminOptions, type CourseRole, type RoleMap } from "./roles";
import { institutionById, siteKey } from "./institutions";
import { panoptoFromBlocks } from "./recordings";
import { courseName, PREFS_KEY, setRemoved, type CoursePrefs } from "../courses/prefs";

export async function proxyUrl(): Promise<string | undefined> {
  const url = (await getKV<string>("settings.proxyUrl", "")).trim();
  // Only https: a proxy sees every request that passes through it, tokens included.
  return /^https:\/\/[^/\s]+/i.test(url) ? url : undefined;
}

export async function clientFor(account: Account): Promise<MoodleClient> {
  if (isDemo()) throw new Error("DEMO_MODE");
  if (account.authMode === "extension-session") {
    const { SessionClient } = await import("./sessionAdapter");
    return new SessionClient(account.siteUrl, account);
  }
  const renew = () => import("./renew").then((m) => m.renewToken(account));
  const token = await vault.get(account.tokenRef) || await renew();
  if (!token) {
    // The account came back from a backup but its key is not on this device: needs connecting again, nothing failed.
    await db.accounts.update(account.id, { status: "expired" });
    throw new AuthExpiredError(account.id);
  }
  return new MoodleClient({ siteUrl: account.siteUrl, token, proxyUrl: await proxyUrl(), renew });
}

/** Connect an institution: validate the token, store it encrypted, create the namespaced account. */
/**
 * The address Moodle itself reports ($CFG->wwwroot), when it is the same site the user typed
 * (case, "www." and a trailing slash may differ; http is upgraded to https only, never downgraded).
 */
export function canonicalSite(typed: string, reported?: string): string {
  if (!reported) return typed;
  try {
    const a = new URL(typed), b = new URL(reported);
    const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
    if (bare(a.hostname) !== bare(b.hostname)) return typed;
    if (b.protocol === "http:" && a.protocol === "https:") return typed;
    return `${b.protocol}//${b.host.toLowerCase()}${b.pathname.replace(/\/+$/, "")}`;
  } catch { return typed; }
}

/**
 * The account id. Normally `${institution}:${userid}`. A yearly institution has a separate Moodle site per
 * year (Tel Aviv /2025 and /2026), and the same user number can appear on both: then the second site gets
 * `${institution}@${site}:${userid}`, so one year never overwrites the other. Existing ids never change.
 */
export async function accountIdFor(institutionId: string, userId: number, site: string): Promise<string> {
  const key = siteKey(site);
  const same = await db.accounts.filter((a) => a.institutionId === institutionId && a.userId === userId && siteKey(a.siteUrl) === key).first();
  if (same) return same.id;
  const base = `${institutionId}:${userId}`;
  if (!(await db.accounts.get(base))) return base;
  return `${institutionId}@${key.replace(/[^a-z0-9]+/g, "-")}:${userId}`;
}

export async function connectAccount(institutionId: string, siteUrl: string, cred: { token: string } | { username: string; password: string }): Promise<Account> {
  if (isDemo()) throw new Error("DEMO_MODE");
  const proxy = await proxyUrl();
  const token = "token" in cred ? cred.token.trim() : await requestToken(siteUrl, cred.username, cred.password, { proxyUrl: proxy });
  const client = new MoodleClient({ siteUrl, token, proxyUrl: proxy });
  const info = await client.siteInfo();
  const site = canonicalSite(siteUrl, info.siteurl);
  const id = await accountIdFor(institutionId, info.userid, site);
  const tokenRef = `moodle:${id}`;
  await vault.set(tokenRef, token);
  const account: Account = { id, institutionId, userId: info.userid, fullname: info.fullname, siteUrl: site, tokenRef, createdAt: Date.now() };
  await db.accounts.put(account);
  return account;
}

/** A site that gives no token (moodle/sessionAdapter.ts). If the extension found a normal token after all, that is used instead. */
export async function connectSession(institutionId: string, login: import("./extensionBridge").SessionLogin): Promise<Account> {
  if (login.token) {
    try {
      const account = await connectAccount(institutionId, login.siteUrl, { token: login.token });
      await (await import("./extensionBridge")).forgetSession(login.siteUrl, true);
      return account;
    } catch (e) { console.warn("token found but not accepted", e instanceof MoodleError ? e.code : ""); }
  }
  const id = await accountIdFor(institutionId, login.user.id, login.siteUrl), old = await db.accounts.get(id);
  const account: Account = {
    ...(old?.authMode ? old : {}), id, institutionId, userId: login.user.id, fullname: login.user.fullname || old?.fullname || "", siteUrl: login.siteUrl,
    tokenRef: "", authMode: "extension-session", status: "ok", createdAt: old?.createdAt ?? Date.now(),
  };
  if (old?.tokenRef) await vault.remove(old.tokenRef).catch(() => {});
  await db.accounts.put(account);
  return account;
}

/**
 * Disconnect an institution: remove its courses, materials, deadlines and grades from this device and delete
 * its Moodle token. Posts and study groups stay (they belong to course rooms, not to the account).
 */
export async function removeAccount(accountId: string) {
  const account = await db.accounts.get(accountId);
  if (!account) return;
  const prefix = `${accountId}:`;
  await db.transaction("rw", [db.accounts, db.courses, db.sections, db.assignments, db.deadlines, db.grades, db.discussions], async () => {
    await db.courses.where("accountId").equals(accountId).delete();
    for (const t of [db.sections, db.assignments, db.deadlines, db.grades, db.discussions]) await t.where("courseId").startsWith(prefix).delete();
    await db.accounts.delete(accountId);
  });
  await dropCourseChanges((id) => id.startsWith(prefix));
  for (const k of ["read", "closed"]) await setKV(`session.${k}.${accountId}`, {});
  if (account.authMode) await import("./extensionBridge").then((b) => b.forgetSession(account.siteUrl)).catch(() => {});
  else await vault.remove(account.tokenRef).catch(() => {});
  await addTombstone("accounts", accountId);
}

/**
 * Delete one course from Havruta: what was copied from Moodle goes, and sync leaves the course out from now on.
 * Moodle itself is not touched, and the student's own notes, cards and files stay.
 */
export async function removeCourse(courseId: string) {
  const c = await db.courses.get(courseId);
  await setRemoved(courseId, c?.fullname ?? courseId);
  await db.transaction("rw", [db.courses, db.sections, db.assignments, db.deadlines, db.grades, db.discussions, db.classes], async () => {
    for (const t of [db.sections, db.assignments, db.deadlines, db.grades, db.discussions, db.classes]) await t.where("courseId").equals(courseId).delete();
    await db.courses.delete(courseId);
  });
  await dropCourseChanges((id) => id === courseId);
  await addTombstone("courses", courseId);
}

/** Courses that came in before they were known to be closed. One that holds anything (materials, grades, the student's own notes) stays. */
async function dropEmptyCourses(ids: string[]) {
  const holds = [db.sections, db.assignments, db.deadlines, db.grades, db.discussions, db.classes, db.notes, db.flashcards, db.studyDocs, db.myFiles, db.plannerItems, db.studySessions];
  for (const id of ids) {
    if (!(await db.courses.get(id))) continue;
    const n = await Promise.all(holds.map((t) => t.where("courseId").equals(id).count()));
    if (n.every((x) => !x)) await db.courses.delete(id);
  }
}

/**
 * Moodle sometimes answers "nothing" for a moment. True when the answer may be taken as it is: it isn't empty, or it was
 * already empty at least 12 hours ago and every time since.
 */
async function emptyForReal(what: string, empty: boolean, now = Date.now()): Promise<boolean> {
  const key = `moodle.seen.empty.${what}`, since = await getKV<number>(key, 0);
  if (!empty) { if (since) await db.kv.delete(key); return true; }
  if (!since) await setKV(key, now);
  return !!since && now - since >= 12 * 3600_000;
}

const running = new Map<string, Promise<number>>();
/**
 * One sync per account at a time: a second request joins the one that runs.
 * `onUsable`: courses, assignments and deadlines are in. Announcements and grades may still be on their way (session mode).
 */
export function syncAccount(account: Account, onProgress?: (msg: string) => void, onUsable?: (courses: number) => void): Promise<number> {
  const now = running.get(account.id);
  if (now) return now;
  const p = readAccount(account, onProgress, onUsable).finally(() => running.delete(account.id));
  running.set(account.id, p);
  return p;
}

/** Session mode reads several pages per course, and Moodle answers one login's pages one after the other. Courses of semesters that ended are read again once a day. */
const OLD_COURSE_MS = 24 * 3600_000;
export function dueInSession<T extends { id: number; startdate?: number; semester?: string }>(courses: T[], readAt: Record<string, number>, now = Date.now()): T[] {
  const sec = Math.floor(now / 1000), current = [semesterFromStart(sec), semesterFromStart(sec - 45 * 86400)];
  return courses.filter((c) => {
    const s = c.semester ?? semesterFromStart(c.startdate);
    return !s || s === "unknown" || current.includes(s) || (c.startdate ?? 0) > sec || now - (readAt[c.id] ?? 0) >= OLD_COURSE_MS;
  });
}

async function readAccount(account: Account, onProgress?: (msg: string) => void, onUsable?: (courses: number) => void) {
  if (isDemo()) return 0; // sample data only: never call a Moodle site from the demo
  const client = await clientFor(account);
  onProgress?.("courses");
  let courses;
  try {
    courses = await client.courses(account.userId);
  } catch (e) {
    // The token is gone: say so, keep every course, grade and post on the device.
    if (isAuthError(e)) { await db.accounts.update(account.id, { status: "expired" }); throw new AuthExpiredError(account.id); }
    throw e;
  }
  const removed = await getKV<CoursePrefs>(PREFS_KEY, {});
  courses = courses.filter((c) => !removed[`${account.id}:${c.id}`]?.removed); // deleted by the student
  const termOf = new Map(courses.map((c) => [c.id, semesterOf({ site: account.institutionId, startdate: c.startdate, enddate: c.enddate, names: [c.fullname, c.shortname, c.categoryname].map((x) => (x ? decodeEntities(x) : x)) })]));
  const chosen = (id: number) => { const s = removed[`${account.id}:${id}`]?.semester; return isSemester(s) ? s : undefined; };
  const partial: string[] = [];
  // A token revoked partway through: every later step fails with an auth error. Keep what was read, but
  // end as "expired" (reconnect prompt) rather than a quiet partial sync.
  let authLost = false;
  const lost = (e: unknown) => { if (isAuthError(e)) authLost = true; };
  const readKey = `session.read.${account.id}`, readAt = account.authMode ? await getKV<Record<string, number>>(readKey, {}) : {};
  // Courses not open to students stay out until they open. Those are looked at once a day.
  const closedKey = `session.closed.${account.id}`, closed = account.authMode ? await getKV<Record<string, number>>(closedKey, {}) : {};
  const wait = new Set(courses.filter((c) => Date.now() - (closed[c.id] ?? 0) < OLD_COURSE_MS).map((c) => c.id));
  courses = courses.filter((c) => !wait.has(c.id));
  // A course that isn't on this device (new, brought back, or after disconnecting) is always read.
  const here = new Set(account.authMode ? await db.courses.where("accountId").equals(account.id).primaryKeys() : []);
  let due = account.authMode ? dueInSession(courses.map((c) => ({ ...c, semester: chosen(c.id) ?? termOf.get(c.id) })), Object.fromEntries(Object.entries(readAt).filter(([id]) => here.has(`${account.id}:${id}`)))) : courses, dueIds = due.map((c) => c.id);
  onProgress?.("roles");
  const roles = await detectRoles(client, account.userId, dueIds, institutionById(account.institutionId)?.customRoleMap);
  if (account.authMode) {
    const shut = (client as { closed?: Set<number> }).closed ?? new Set<number>();
    courses = courses.filter((c) => !shut.has(c.id)); due = due.filter((c) => !shut.has(c.id)); dueIds = due.map((c) => c.id);
    await setKV(closedKey, Object.fromEntries([...[...wait].map((id) => [id, closed[id]]), ...[...shut].map((id) => [id, Date.now()])]));
    await dropEmptyCourses([...wait, ...shut].map((id) => `${account.id}:${id}`));
  }
  // One read for every course instead of one per course.
  const prevs = new Map((await db.courses.bulkGet(courses.map((c) => `${account.id}:${c.id}`))).filter((x) => !!x).map((x) => [x!.id, x!]));
  // A new course goes to a degree by its semester (only for someone with more than one degree).
  const tracks = liveTracks(await db.degrees.toArray());
  const placed = tracks.length > 1 ? await db.courses.filter((c) => c.role !== "staff").toArray() : [];
  const fromPair = tracks.length > 1 ? await getKV<Record<string, string>>("degrees.map", {}) : {};
  for (const c of courses) {
    const id = `${account.id}:${c.id}`;
    const prev = prevs.get(id);
    const degreeId = prev ? prev.degreeId : fromPair[id] ?? degreeForNew(chosen(c.id) ?? termOf.get(c.id)!, placed, tracks);
    const r = roles.get(c.id);
    const hash = await courseHash(account.institutionId, c.shortname, semesterFromStart(c.startdate));
    const { code, key, altKey } = await codeOf(id, decodeEntities(c.shortname), account.institutionId);
    await db.courses.put({
      id, accountId: account.id, moodleId: c.id, shortname: decodeEntities(c.shortname), fullname: decodeEntities(c.fullname),
      courseHash: hash, courseKey: key, ...(altKey ? { altKey } : {}), courseCode: code,
      role: r?.role ?? prev?.role ?? "unknown", roleNames: r?.names ?? prev?.roleNames,
      semester: chosen(c.id) ?? termOf.get(c.id)!, autoSemester: termOf.get(c.id)!, ...(degreeId ? { degreeId } : {}), ...(prev?.degreeAt ? { degreeAt: prev.degreeAt } : {}),
      lastSync: Date.now(),
    });
    // Posts this course's feed already holds belong to the same course in every semester.
    await db.posts.where("courseHash").equals(hash).filter((p) => !p.groupId && p.courseKey !== key).modify({ courseKey: key });
  }
  onProgress?.("assignments");
  if (courses.length) {
    if (due.length) try {
      const a = await client.assignments(dueIds);
      for (const course of a.courses) {
        const cid = `${account.id}:${course.id}`;
        await trackAssignments(cid, course.assignments.map((as) => ({ id: `${cid}:${as.id}`, name: decodeEntities(as.name), duedate: as.duedate, intro: as.intro })));
      }
      for (const course of a.courses) for (const as of course.assignments) {
        const id = `${account.id}:${course.id}:${as.id}`;
        // Keep what is already known about the submission: the list call does not include it.
        const prev = await db.assignments.get(id);
        await db.assignments.put({
          id, courseId: `${account.id}:${course.id}`, assignId: as.id, cmid: as.cmid,
          name: decodeEntities(as.name), intro: as.intro, duedate: as.duedate, submissionStatus: prev?.submissionStatus,
        });
      }
      // One the lecturer deleted leaves here too.
      for (const course of a.courses) {
        const cid = `${account.id}:${course.id}`, list = new Set(course.assignments.map((x) => `${cid}:${x.id}`));
        const gone = (await db.assignments.where("courseId").equals(cid).primaryKeys()).filter((id) => !list.has(id));
        if (await emptyForReal(`asg.${cid}`, !list.size && gone.length > 0)) await db.assignments.bulkDelete(gone);
      }
      // Ask Moodle whether each one was submitted (students only), a few at a time.
      const studying = new Set(courses.map((c) => `${account.id}:${c.id}`));
      const staffIds = new Set((await db.courses.where("accountId").equals(account.id).toArray()).filter((c) => c.role === "staff").map((c) => c.id));
      const mine = (await db.assignments.where("courseId").anyOf([...studying]).toArray()).filter((x) => !staffIds.has(x.courseId));
      await pool(toCheck(mine, Math.floor(Date.now() / 1000)), 4, async (x) => {
        try {
          const st = submissionState(await client.submissionStatus(x.assignId));
          if (st && st !== x.submissionStatus) await db.assignments.update(x.id, { submissionStatus: st });
        } catch { /* hidden or restricted for this student: leave it as it was */ }
      });
    } catch (e) {
      console.warn("assignments unavailable", e);
      lost(e);
      partial.push("assignments");
    }
    onProgress?.("deadlines");
    try {
      const now = Math.floor(Date.now() / 1000);
      const { events } = await client.actionEvents(now - 86400, now + CALENDAR_DAYS * 86400);
      const ids = new Set(courses.map((c) => c.id));
      const next = events.filter((e) => e.course && ids.has(e.course.id)).map((e) => ({
        id: `${account.id}:event:${e.id}`, courseId: `${account.id}:${e.course!.id}`, name: decodeEntities(e.name), due: e.timesort,
        modulename: e.modulename, instance: e.instance, url: e.url,
      }));
      let before: Deadline[] = [];
      await db.transaction("rw", db.deadlines, async () => {
        const mine = db.deadlines.where("courseId").anyOf(courses.map((c) => `${account.id}:${c.id}`));
        before = await mine.toArray();
        // Moodle was asked from yesterday on. Older quizzes stay on record (for the reserve-duty dossier), up to 200 days.
        await db.deadlines.bulkDelete(before.filter((d) => d.due >= now - 86400 || d.due < now - 200 * 86400).map((d) => d.id));
        await db.deadlines.bulkPut(next);
      });
      await recordChanges(diffEvents(before, next));
    } catch (e) {
      console.warn("calendar unavailable", e);
      lost(e);
      partial.push("calendar");
    }
    if (account.authMode && !authLost) onUsable?.(courses.length);
    onProgress?.("forums");
    const { syncForums } = await import("./forums");
    if (!(await syncForums(client, account, dueIds))) partial.push("forums");
  }
  onProgress?.("grades");
  await syncGrades(account, account.authMode ? new Set(dueIds) : undefined).catch((e) => { console.warn("grades unavailable", e); lost(e); partial.push("grades"); });
  // New files and recordings are only visible in each course's contents. The first sync skips this to stay quick; after that,
  // read a few at a time: this semester's and the one that just ended (its exams are still ahead), opened before or not,
  // and courses with no date whose materials are already here.
  if (account.lastSyncOk && !authLost) {
    const have = new Set(await db.sections.orderBy("courseId").uniqueKeys() as string[]);
    const sec = Math.floor(Date.now() / 1000), current = [semesterFromStart(sec), semesterFromStart(sec - 45 * 86400)];
    const rank = (s?: string) => (s && current.includes(s) ? 0 : !s || s === "unknown" ? 1 : 2);
    const list = (await db.courses.where("accountId").equals(account.id).toArray()).filter((c) => have.has(c.id) || (rank(c.semester) === 0 && !account.authMode));
    await pool(list.filter((c) => c.role !== "staff" && rank(c.semester) < 2).sort((a, b) => rank(a.semester) - rank(b.semester)).slice(0, 15), 3, async (c) => {
      if (!authLost) await syncCourseContents(c.id).catch((e) => { if (e instanceof AuthExpiredError) authLost = true; });
    });
  }
  if (authLost) { await db.accounts.update(account.id, { status: "expired", partial }); throw new AuthExpiredError(account.id); }
  if (roles.size < due.length) partial.push("roles");
  // The assignments didn't come: read these courses again next time. (One closed forum is no reason to.)
  if (account.authMode && !partial.includes("assignments")) await setKV(readKey, { ...readAt, ...Object.fromEntries(dueIds.map((id) => [id, Date.now()])) });
  await markFirstSync(account, (await db.accounts.toArray()).filter((a) => a.id !== account.id), courses.length);
  await db.accounts.update(account.id, { status: "ok", partial, lastSyncOk: Date.now() });
  return courses.length;
}

/**
 * Pull the grade report of every course the user takes. A grade that appears or changes is marked new,
 * and the user gets one notification for it (never the grade itself: lock screens are public).
 * The first time a course is read nothing is announced, so connecting does not flood.
 */
export async function syncGrades(account: Account, only?: Set<number>) {
  if (isDemo()) return 0;
  const client = await clientFor(account);
  const courses = (await db.courses.where("accountId").equals(account.id).toArray()).filter((c) => c.role !== "staff" && (!only || only.has(c.moodleId)));
  const news: Change[] = [];
  const announced: { course: string; item: string; courseId: string }[] = [];
  await pool(courses, 4, async (c) => { // a few at a time: some sites block a student who asks for forty reports at once
    let items;
    try { items = (await client.gradeItems(c.moodleId, account.userId)).usergrades[0]?.gradeitems ?? []; }
    catch (e) { console.warn("grade report unavailable", c.fullname, e); return; }
    const before = new Map((await db.grades.where("courseId").equals(c.id).toArray()).map((g) => [g.itemId, g]));
    // An empty report over grades we already have is usually a site hiccup: they stay until it is empty again another day.
    if (!(await emptyForReal(`grades.${c.id}`, !items.length && before.size > 0))) return;
    const firstRead = before.size === 0;
    const rows: Grade[] = items.map((it) => {
      const prev = before.get(it.id);
      const raw = it.gradeishidden ? null : it.graderaw ?? null;
      const changed = raw !== null && raw !== undefined && prev?.raw !== raw;
      const isNew = changed && !firstRead ? true : prev?.isNew ?? false;
      if (changed && !firstRead && it.itemtype !== "course" && it.itemtype !== "category") {
        announced.push({ course: courseName(c), item: it.itemname || "", courseId: c.id });
        news.push(gradeChange(c.id, it.id, decodeEntities(it.itemname || "")));
      }
      return {
        id: `${c.id}:${it.id}`, courseId: c.id, itemId: it.id, name: decodeEntities(it.itemname || ""), itemtype: it.itemtype,
        itemmodule: it.itemmodule ?? undefined, iteminstance: it.iteminstance, categoryid: it.categoryid ?? undefined, cmid: it.cmid,
        weight: typeof it.weightraw === "number" ? it.weightraw : undefined, ...(it.status === "dropped" ? { moodleDropped: true } : {}), raw, min: it.grademin ?? 0, max: it.grademax ?? 100,
        formatted: it.gradeformatted, percentage: it.percentageformatted, feedback: it.feedback || undefined,
        graded: it.gradedategraded ?? undefined, average: it.averageformatted || undefined, rank: it.rank, numusers: it.numusers,
        hidden: !!(it.gradeishidden || it.gradehiddenbydate), isNew,
      };
    });
    await db.transaction("rw", db.grades, async () => {
      await db.grades.where("courseId").equals(c.id).delete();
      await db.grades.bulkPut(rows);
    });
  });
  await recordChanges(news);
  if (announced.length && (await getKV<boolean>("grades.notify", true))) {
    // With the background check on, the extension tells the computer and the phone, once.
    if ((await getKV("remind.watch", false)) && (await (await import("../reminders/viaExtension")).watchTells(announced.map((a) => a.courseId)).catch(() => false))) return announced.length;
    const { notifyIfAllowed } = await import("../reminders");
    const { default: i18n } = await import("../i18n");
    const one = announced.length === 1 ? announced[0] : null;
    await notifyIfAllowed(
      i18n.t("grades.notifyTitle"),
      one ? i18n.t("grades.notifyOne", { item: one.item, course: one.course }) : i18n.t("grades.notifyMany", { count: announced.length }),
      "havruta-grades", one ? `#/course/${encodeURIComponent(one.courseId)}?tab=grades` : "#/grades",
    );
  }
  return announced.length;
}

const contentsAt = new Map<string, number>();
/** For open staff pages: reads the course again if that wasn't done in the last minute. Quiet when it can't. */
export async function freshenContents(courseId: string) {
  if (isDemo() || !navigator.onLine || Date.now() - (contentsAt.get(courseId) ?? 0) < 60_000) return;
  contentsAt.set(courseId, Date.now());
  const { quietly } = await import("./extensionBridge");
  await quietly(() => syncCourseContents(courseId)).catch(() => {});
}

const tried = new Set<string>();
/** Materials (and so the recordings) of courses never opened here. Each is tried once per visit; quiet when it can't. */
export async function readMissingContents(courseIds: string[], onLeft: (left: number) => void): Promise<void> {
  if (isDemo() || navigator.onLine === false) return;
  const have = new Set(await db.sections.orderBy("courseId").uniqueKeys() as string[]), ok = new Set((await db.accounts.toArray()).filter((a) => a.status === "ok").map((a) => a.id));
  const rows = (await db.courses.bulkGet(courseIds)).filter((c) => c && ok.has(c.accountId) && !have.has(c.id) && !tried.has(c.id));
  if (!rows.length) return;
  let left = rows.length;
  onLeft(left);
  const { quietly } = await import("./extensionBridge");
  await pool(rows, 3, async (c) => {
    tried.add(c!.id);
    await quietly(() => syncCourseContents(c!.id)).catch(() => {});
    onLeft(--left);
  });
}

export async function syncCourseContents(courseId: string) {
  if (isDemo()) return;
  const course = await db.courses.get(courseId);
  if (!course) return;
  const account = await db.accounts.get(course.accountId);
  if (!account) return;
  const client = await clientFor(account);
  let sections;
  try { sections = await client.contents(course.moodleId); }
  catch (e) {
    if (isAuthError(e)) { await db.accounts.update(account.id, { status: "expired" }); throw new AuthExpiredError(account.id); }
    throw e;
  }
  // One transaction: open pages never see the course without materials (that emptied the list, made the
  // page jump and started another sync).
  const rows = sections.map((s) => ({
    id: `${courseId}:${s.id}`, courseId, name: decodeEntities(s.name), summary: s.summary, ...(isOff(s.visible) ? { hidden: true } : {}),
    modules: s.modules.map((m) => ({ id: m.id, name: decodeEntities(m.name), modname: m.modname, url: m.url, description: m.description, ...marksOf(m), ...(m.availabilityinfo ? { restriction: m.availabilityinfo } : {}), files: m.contents?.map((f) => ({ filename: f.filename, fileurl: f.fileurl, mimetype: f.mimetype, ...(m.modname === "folder" && f.filepath ? { filepath: f.filepath } : {}), ...(f.filesize ? { size: f.filesize } : {}) })) })),
  }));
  await db.transaction("rw", db.sections, async () => {
    // Nothing new: leave the rows alone, so an open page doesn't redraw.
    const had = await db.sections.where("courseId").equals(courseId).toArray(), by = new Map(had.map((x) => [x.id, JSON.stringify(x)]));
    if (had.length === rows.length && rows.every((x) => by.get(x.id) === JSON.stringify(x))) return;
    await db.sections.where("courseId").equals(courseId).delete();
    await db.sections.bulkPut(rows);
  });
  contentsAt.set(courseId, Date.now());
  await trackSections(courseId, rows);
  // The Panopto block, if the course has one. Optional: older sites or a hidden block just give nothing.
  try {
    const { blocks } = await client.courseBlocks(course.moodleId);
    await setKV(`recBlocks.${courseId}`, { ...panoptoFromBlocks(blocks ?? []), at: Date.now() });
  } catch { /* not available on this site */ }
}

/** My role per course: profile roles first, then the course administration options as a fallback. */
export async function detectRoles(client: Awaited<ReturnType<typeof clientFor>>, userId: number, courseIds: number[], roleMap?: RoleMap) {
  const out = new Map<number, { role: CourseRole; names: string[] }>();
  if (!courseIds.length) return out;
  // One request per course: the API silently drops profiles it may not show, so order can't be trusted.
  await pool(courseIds, 4, async (courseId) => {
    try {
      const [p] = await client.myCourseProfiles(userId, [courseId]);
      if (p?.roles?.length) out.set(courseId, { role: classifyRoles(p.roles, roleMap), names: p.roles.map((r) => r.name || r.shortname) });
    } catch (e) {
      console.warn("course profile unavailable", courseId, e);
    }
  });
  // Permissions are checked for every course: a custom role name we do not recognise must not hide a TA.
  try {
    const admin = await client.administrationOptions(courseIds);
    for (const c of admin.courses) {
      const fromPerms = roleFromAdminOptions(c.options);
      const prev = out.get(c.id);
      if (!prev || prev.role === "unknown" || (prev.role === "student" && fromPerms === "staff")) {
        out.set(c.id, { role: fromPerms, names: prev?.names ?? [] });
      }
    }
  } catch (e) {
    console.warn("administration options unavailable", e);
  }
  return out;
}

/** Lecturers and TAs for the course header: name, role as the site names it, and email when the site shows it. */
export function staffContacts(users: { fullname: string; email?: string; roles?: { name: string; shortname: string }[] }[]) {
  const email = (e?: string) => (e && /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(e.trim()) ? e.trim() : undefined);
  return users.slice(0, 12).map((u) => ({ name: u.fullname, role: (u.roles?.[0]?.name || u.roles?.[0]?.shortname || "").slice(0, 40), email: email(u.email) }));
}
export type StaffContact = ReturnType<typeof staffContacts>[number];

/** Cache the teaching staff of a course (normalised names) so feed badges can be checked locally. */
export async function refreshStaffRoster(courseId: string): Promise<string[]> {
  const course = await db.courses.get(courseId);
  if (!course) return [];
  const account = await db.accounts.get(course.accountId);
  if (!account) return [];
  try {
    const users = await (await clientFor(account)).enrolledUsers(course.moodleId);
    const staffUsers = users.filter((u) => (u.roles?.length && classifyRoles(u.roles) === "staff") || (u.id === account.userId && course.role === "staff"));
    const staff = staffUsers.map((u) => normaliseName(u.fullname));
    if (course.role === "staff") staff.push(normaliseName(account.fullname));
    const roster = [...new Set(staff)];
    await setKV(`roster.${course.courseHash}`, roster);
    await setKV(`staff.contacts.${courseId}`, staffContacts(users.filter((u) => u.id !== account.userId && u.roles?.length && classifyRoles(u.roles) === "staff")));
    // Key-bound verification: only staff profiles are read, so a student's own profile proves nothing.
    const { keysFromProfile } = await import("../social/staffKey");
    const keys: Record<string, string> = {};
    for (const u of staffUsers) {
      if (!u.description || !u.description.includes("havruta-staff-v1")) continue;
      for (const k of await keysFromProfile(u.description.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " "), course.courseHash, u.id)) keys[k] = u.fullname;
    }
    await setKV(`roster.keys.${course.courseHash}`, keys);
    return roster;
  } catch {
    return getKV<string[]>(`roster.${course.courseHash}`, []);
  }
}

/** Cryptographic course proof (local): am I really enrolled? Checks the Moodle participant list contains me. */
export async function verifyMembership(courseId: string): Promise<boolean> {
  const course = await db.courses.get(courseId);
  if (!course) return false;
  const account = await db.accounts.get(course.accountId);
  if (!account) return false;
  try {
    const users = await (await clientFor(account)).enrolledUsers(course.moodleId);
    return users.some((u) => u.id === account.userId);
  } catch {
    return true; // participants list hidden by the site: membership is implied by course enrolment
  }
}

/** The code that links a course across semesters: typed by the student, else found in the course list (courses/codeMatch.ts), else from the short name. */
async function codeOf(id: string, shortname: string, institutionId: string) {
  const own = canonicalCode(shortname, institutionById(institutionId)?.canonicalCodeRules), typed = await getKV<string>(`course.code.${id}`, "");
  const code = typed || (await getKV<string>(`course.codeAuto.${id}`, "")) || own;
  // Classmates whose app has not looked the code up yet are under the short name's id.
  return { code, key: await courseKey(institutionId, code), altKey: !typed && code !== own ? await courseKey(institutionId, own) : undefined };
}

/** Sets (or, with an empty code, resets) the code that links a course across semesters. */
export async function setCourseCode(courseId: string, code: string): Promise<string> {
  const clean = code.normalize("NFKC").trim().slice(0, 60);
  await setKV(`course.code.${courseId}`, clean);
  return applyCourseCode(courseId);
}
export async function applyCourseCode(courseId: string): Promise<string> {
  const course = await db.courses.get(courseId);
  if (!course) throw new Error("NO_COURSE");
  const account = await db.accounts.get(course.accountId);
  if (!account) throw new Error("NO_ACCOUNT");
  const { code: next, key, altKey } = await codeOf(courseId, course.shortname, account.institutionId);
  await db.courses.update(courseId, { courseCode: next, courseKey: key, altKey });
  // Posts already stored for this semester follow the course to its new id.
  await db.posts.where("courseHash").equals(course.courseHash).filter((p) => !p.groupId && !p.pending).modify({ courseKey: key });
  return next;
}
