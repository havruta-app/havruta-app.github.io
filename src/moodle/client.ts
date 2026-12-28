import { track } from "../usageLazy";
import { within } from "../util/timeout";
/**
 * Minimal Moodle Web Services REST client that runs in the browser.
 * webservice/rest/server.php sends `Access-Control-Allow-Origin: *`, so direct calls work.
 * login/token.php may lack CORS on older sites — then the user pastes a token
 * (Moodle: Preferences → Security keys) or uses an optional personal proxy.
 */
export class MoodleError extends Error {
  /** debuginfo is filled only when the site has debugging on; it names the bad parameter. */
  constructor(message: string, public code?: string, public debuginfo?: string) { super(message); }
}

/**
 * True when Moodle refused the token itself (expired, revoked, or the user's sessions were reset),
 * as opposed to a missing permission for one function ("Access control exception") or a network problem.
 */
export function isAuthError(e: unknown): boolean {
  if (!(e instanceof MoodleError)) return false;
  if (e.code === "invalidtoken" || e.code === "invalidsesskey") return true;
  // Only the token itself being bad. "The service linked to the user token does not contain the function…"
  // also mentions the token but means one function is switched off on this site: not expired.
  const text = `${e.message} ${e.debuginfo ?? ""}`;
  return e.code === "accessexception" && /invalid token|token (has )?expired|token not found/i.test(text) && !/does not contain the function/i.test(text);
}

export class AuthExpiredError extends Error {
  constructor(public accountId: string) { super("AUTH_EXPIRED"); }
}

export interface MoodleClientOptions {
  siteUrl: string;
  token: string;
  /** Optional personal proxy (e.g. user's Cloudflare Worker) that forwards to siteUrl. */
  proxyUrl?: string;
  fetchImpl?: typeof fetch;
  /** Asks for a new token when Moodle no longer takes this one (moodle/renew.ts). Null: the student has to log in. */
  renew?: () => Promise<string | null>;
}

/** Moodle can be slow on a course list, but not this slow: a site that never answers must not hold the sync forever. */
const ANSWER_MS = 75_000;
export const MOBILE_SERVICE = "moodle_mobile_app";
const SITE_INFO = "core_webservice_get_site_info";

function base(siteUrl: string, proxyUrl?: string) {
  return proxyUrl ? `${proxyUrl.replace(/\/+$/, "")}/?target=${encodeURIComponent(siteUrl)}&path=` : `${siteUrl}`;
}

/** Flattens nested params into Moodle's `a[0][b]=c` form encoding. */
export function encodeParams(params: Record<string, unknown>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(params)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) v.forEach((item, i) => {
      if (typeof item === "object" && item !== null) encodeParams(item as Record<string, unknown>, `${key}[${i}]`, out);
      else out.append(`${key}[${i}]`, String(item));
    });
    else if (typeof v === "object") encodeParams(v as Record<string, unknown>, key, out);
    else out.append(key, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  return out;
}

export async function requestToken(siteUrl: string, username: string, password: string, opts: { proxyUrl?: string; fetchImpl?: typeof fetch } = {}): Promise<string> {
  const f = opts.fetchImpl ?? fetch;
  const body = new URLSearchParams({ username, password, service: MOBILE_SERVICE });
  let res: Response;
  try {
    res = await f(`${base(siteUrl, opts.proxyUrl)}/login/token.php`, { method: "POST", body, signal: within(ANSWER_MS) });
  } catch {
    throw new MoodleError("CORS_OR_NETWORK", "cors");
  }
  const json = await res.json();
  if (json.error || !json.token) throw new MoodleError(json.error ?? "No token", json.errorcode);
  return json.token as string;
}

export interface RawDiscussion {
  id: number; discussion: number; name?: string; subject?: string; message?: string; userfullname?: string;
  created?: number; modified?: number; timemodified?: number; numreplies?: number | string; pinned?: boolean;
}

/**
 * Saving and submitting answer a refusal (past the due date, an empty submission…) with a list of warnings, not an error.
 * The reason in the site's language is in `item`, sometimes after ids; `message` is a general English sentence.
 */
function refused(r: unknown) {
  const w = Array.isArray(r) ? (r[0] as { item?: string; message?: string; warningcode?: string } | undefined) : undefined;
  if (!w) return;
  const why = String(w.item ?? "").replace(/^User id:.*?Notices:/s, "").trim();
  throw new MoodleError(why || w.message || w.warningcode || "Not saved", w.warningcode);
}

export class MoodleClient {
  constructor(private o: MoodleClientOptions) {}

  get siteUrl() { return this.o.siteUrl; }

  /** Calls Moodle. A token that ended is replaced quietly when that is possible, and the call is made once more. */
  async call<T = any>(wsfunction: string, params: Record<string, unknown> = {}): Promise<T> {
    const used = this.o.token;
    try { return await this.once<T>(wsfunction, params); }
    catch (e) {
      if (!(await this.tokenEnded(e, wsfunction, used))) throw e;
      if (this.o.token === used) {
        const token = await this.o.renew?.();
        if (token) this.o.token = token;
        else if (this.o.token === used) throw isAuthError(e) ? e : new MoodleError((e as MoodleError).message, "invalidtoken");
      }
      return this.once<T>(wsfunction, params);
    }
  }

  /**
   * An ended token is often answered with a plain "Access control exception", like a function that is not allowed:
   * the reason is shown only on sites in debug mode. The basic site call, open to every token, tells them apart.
   */
  private checked?: { token: string; ended: Promise<boolean> };
  private async tokenEnded(e: unknown, fn: string, used: string): Promise<boolean> {
    if (isAuthError(e)) return true;
    if (!this.o.renew || !(e instanceof MoodleError) || e.code !== "accessexception") return false;
    if (/does not contain the function/i.test(`${e.message} ${e.debuginfo ?? ""}`)) return false;
    if (fn === SITE_INFO) return true;
    if (this.checked?.token !== used) {
      this.checked = { token: used, ended: this.once(SITE_INFO, {}, used).then(() => false, (x) => isAuthError(x) || (x instanceof MoodleError && x.code === "accessexception")) };
    }
    return this.checked.ended;
  }

  private async once<T = any>(wsfunction: string, params: Record<string, unknown>, token = this.o.token): Promise<T> {
    const f = this.o.fetchImpl ?? fetch;
    const body = encodeParams({ ...params, wstoken: token, wsfunction, moodlewsrestformat: "json" });
    let res: Response;
    try {
      res = await f(`${base(this.o.siteUrl, this.o.proxyUrl)}/webservice/rest/server.php`, { method: "POST", body, signal: within(ANSWER_MS) });
    } catch {
      throw new MoodleError("CORS_OR_NETWORK", "cors");
    }
    if (!res.ok) throw new MoodleError(`HTTP ${res.status}`);
    const json = await res.json().catch((e) => { throw e?.name === "TimeoutError" || e?.name === "AbortError" ? new MoodleError("CORS_OR_NETWORK", "cors") : e; });
    if (json && typeof json === "object" && "exception" in json) throw new MoodleError(json.message, json.errorcode, json.debuginfo);
    return json as T;
  }

  siteInfo() {
    return this.call<{ userid: number; fullname: string; sitename: string; lang: string; siteurl?: string; functions: { name: string }[] }>("core_webservice_get_site_info");
  }

  courses(userid: number) {
    return this.call<{ id: number; shortname: string; fullname: string; startdate?: number; enddate?: number; category?: number; categoryname?: string }[]>("core_enrol_get_users_courses", { userid });
  }

  /** One activity as it is right now, with its visibility for students. */
  moduleInfo(cmid: number) {
    return this.call<{ cm: { id: number; visible?: number; visibleoncoursepage?: number } }>("core_course_get_course_module", { cmid });
  }

  contents(courseid: number) {
    return this.call<{ id: number; name: string; summary: string; visible?: number; modules: { id: number; name: string; modname: string; url?: string; description?: string; visible?: number; visibleoncoursepage?: number; availabilityinfo?: string; dates?: { label?: string; timestamp: number }[]; contents?: { filename: string; fileurl: string; mimetype?: string; filepath?: string; filesize?: number }[] }[] }[]>("core_course_get_contents", { courseid });
  }

  /** Blocks on the course page, with their content (used to find the Panopto block). In the mobile service since Moodle 3.6. */
  courseBlocks(courseid: number) {
    return this.call<{ blocks: { instanceid: number; name: string; region?: string; contents?: { title?: string; content?: string } }[] }>("core_block_get_course_blocks", { courseid, returncontents: 1 });
  }

  assignments(courseids: number[]) {
    return this.call<{ courses: { id: number; assignments: { id: number; cmid: number; name: string; intro: string; duedate: number; /** The maximum grade; below 0: a scale (its id), 0: not graded. */ grade?: number; /** 1: saving keeps a draft. 0: every save is the submission itself. */ submissiondrafts?: number; configs?: { plugin: string; subtype: string; name: string; value: string }[] }[] }[] }>("mod_assign_get_assignments", { courseids });
  }

  /**
   * Calendar "action events": everything with a due time that still needs the user (quizzes, assignments, forums…).
   * Moodle returns at most 50 per call (limitnum 1–50), so page with aftereventid.
   * Sites differ in what they accept, so on "invalidparameter" retry with fewer parameters.
   */
  async actionEvents(from: number, to: number, maxPages = 6) {
    type Ev = { id: number; name: string; timesort: number; modulename?: string; instance?: number; url?: string; course?: { id: number } };
    const variants: { label: string; params: (after: number) => Record<string, unknown> }[] = [
      { label: "full", params: (after) => ({ timesortfrom: from, timesortto: to, aftereventid: after, limitnum: 50, limittononsuspendedevents: true }) },
      { label: "paged", params: (after) => ({ timesortfrom: from, timesortto: to, aftereventid: after, limitnum: 50 }) },
      { label: "basic", params: () => ({ timesortfrom: from, timesortto: to }) },
    ];
    let lastErr: unknown;
    for (const v of variants) {
      try {
        const events: Ev[] = [];
        let after = 0;
        for (let page = 0; page < maxPages; page++) {
          const r = await this.call<{ events: Ev[]; lastid?: number }>("core_calendar_get_action_events_by_timesort", v.params(after));
          events.push(...r.events);
          if (v.label === "basic" || r.events.length < 50 || !r.lastid) break;
          after = r.lastid;
        }
        return { events, variant: v.label };
      } catch (e) {
        lastErr = e;
        if (!(e instanceof MoodleError) || e.code !== "invalidparameter") throw e;
      }
    }
    throw lastErr;
  }

  /** The user's grade report for one course: every item with weight, range, grade and feedback. */
  gradeItems(courseid: number, userid: number) {
    type Item = {
      id: number; itemname?: string | null; itemtype: string; itemmodule?: string | null; iteminstance?: number; categoryid?: number | null; cmid?: number;
      weightraw?: number; status?: string; graderaw?: number | null; grademin?: number; grademax?: number; gradeformatted?: string; percentageformatted?: string;
      feedback?: string; gradedategraded?: number | null; averageformatted?: string; rank?: number; numusers?: number; gradeishidden?: boolean; gradehiddenbydate?: boolean;
    };
    return this.call<{ usergrades: { courseid: number; userid: number; gradeitems: Item[] }[] }>("gradereport_user_get_grade_items", { courseid, userid });
  }

  /** The user's permanent calendar export key (fails when the site turned calendar export off). */
  calendarExportToken() {
    return this.call<{ token: string }>("core_calendar_get_calendar_export_token");
  }

  submissionStatus(assignid: number) {
    return this.call<import("./submission").SubmissionResp>("mod_assign_get_submission_status", { assignid });
  }

  enrolledUsers(courseid: number) {
    return this.call<{ id: number; fullname: string; email?: string; description?: string; roles?: { roleid: number; name: string; shortname: string }[] }[]>("core_enrol_get_enrolled_users", { courseid, options: [{ name: "userfields", value: "id,fullname,email,roles,description" }] });
  }

  /** Forums of several courses at once (announcements are type "news"). */
  forumsByCourses(courseids: number[]) {
    return this.call<{ id: number; course: number; type: string; name: string; cmid?: number }[]>("mod_forum_get_forums_by_courses", { courseids });
  }

  /** Newest discussions of a forum. Moodle 3.7+; older sites only have the "paginated" variant. */
  async forumDiscussions(forumid: number, perpage = 15): Promise<RawDiscussion[]> {
    try {
      const r = await this.call<{ discussions: RawDiscussion[] }>("mod_forum_get_forum_discussions", { forumid, sortorder: 1, page: 0, perpage });
      return r.discussions ?? [];
    } catch (e) {
      if (!(e instanceof MoodleError) || !/invalidrecord|servicenotavailable|accessexception|webservice|function|not.*exist/i.test(`${e.code} ${e.message}`)) throw e;
      const r = await this.call<{ discussions: RawDiscussion[] }>("mod_forum_get_forum_discussions_paginated", { forumid, sortby: "timemodified", sortdirection: "DESC", page: 0, perpage });
      return r.discussions ?? [];
    }
  }

  /** All posts of one discussion, oldest first. */
  discussionPosts(discussionid: number) {
    return this.call<{ posts: { id: number; parentid?: number; subject: string; message: string; timecreated: number; author?: { fullname?: string }; capabilities?: { reply?: boolean }; attachments?: { filename: string; fileurl: string; mimetype?: string }[] }[] }>(
      "mod_forum_get_discussion_posts", { discussionid, sortby: "created", sortdirection: "ASC" });
  }

  /** My own profile in several courses at once, including my roles there. */
  myCourseProfiles(userid: number, courseids: number[]) {
    return this.call<{ id: number; enrolledcourses?: unknown; roles?: { roleid: number; name: string; shortname: string }[] }[]>(
      "core_user_get_course_user_profiles", { userlist: courseids.map((courseid) => ({ userid, courseid })) });
  }

  administrationOptions(courseids: number[]) {
    return this.call<{ courses: { id: number; options: { name: string; available: boolean }[] }[] }>("core_course_get_user_administration_options", { courseids });
  }

  /** Append the token so the browser can download pluginfile.php resources. Only ever for this Moodle
   * site's own file links: a link to any other site opens as it is, so the token never leaves Moodle. */
  fileUrl(fileurl: string) {
    const u = new URL(fileurl);
    let site: URL | undefined;
    try { site = new URL(this.o.siteUrl); } catch { /* bad site address: never add the token */ }
    if (!site || u.origin !== site.origin || !/\/(webservice\/)?pluginfile\.php\//.test(u.pathname)) return u.toString();
    u.searchParams.set("token", this.o.token);
    return u.toString();
  }

  /** The file itself, read into memory. */
  async file(fileurl: string): Promise<Blob> {
    const r = await (this.o.fetchImpl ?? fetch)(this.fileUrl(fileurl));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.blob();
  }

  /** Upload a file into the user's draft area. Returns the draft itemid. */
  async uploadDraft(file: File, itemid = 0): Promise<number> {
    const f = this.o.fetchImpl ?? fetch;
    const fd = new FormData();
    fd.append("token", this.o.token);
    fd.append("filearea", "draft");
    fd.append("itemid", String(itemid));
    fd.append("file_1", file, file.name);
    let res: Response;
    try { res = await f(`${base(this.o.siteUrl, this.o.proxyUrl)}/webservice/upload.php`, { method: "POST", body: fd }); }
    catch { throw new MoodleError("CORS_OR_NETWORK", "cors"); }
    // A server in front of Moodle answers a file that is too big with a page of its own, not JSON.
    const json = await res.json().catch(() => null);
    // One refused file is an entry with its own "error"; a refused request is an object with "error" (and "message" on some sites).
    const got = Array.isArray(json) ? json[0] : json;
    if (!Array.isArray(json) || got?.error || !got?.itemid) throw new MoodleError(got?.error || got?.message || (res.ok ? "Upload failed" : `HTTP ${res.status}`), got?.errorcode ?? got?.errortype ?? (res.status === 413 ? "http413" : undefined));
    return got.itemid as number;
  }

  /** Save a draft submission (online text and/or files). Does NOT submit for grading. */
  async saveSubmission(assignmentid: number, opts: { text?: string; draftItemId?: number }) {
    track("submit-draft");
    const plugindata: Record<string, unknown> = {};
    if (opts.text !== undefined) plugindata.onlinetext_editor = { text: opts.text, format: 1, itemid: 0 };
    if (opts.draftItemId) plugindata.files_filemanager = opts.draftItemId;
    refused(await this.call("mod_assign_save_submission", { assignmentid, plugindata }));
  }

  /** Final step — only ever called after explicit user confirmation in the UI. */
  async submitForGrading(assignmentid: number, acceptsubmissionstatement = true) {
    refused(await this.call("mod_assign_submit_for_grading", { assignmentid, acceptsubmissionstatement }));
  }
  /* ---------- teaching staff (Moodle checks the capabilities; students get an access error) ---------- */

  /** Everyone who should submit an assignment, with their group (Moodle 3.2+). */
  assignParticipants(assignid: number) {
    return this.call<{ id: number; fullname: string; submitted?: boolean; requiregrading?: boolean; groupid?: number; groupname?: string }[]>("mod_assign_list_participants", { assignid, groupid: 0, filter: "", onlyids: false });
  }

  /** Submissions with their online text and files. */
  assignSubmissions(assignmentids: number[]) {
    return this.call<{ assignments: { assignmentid: number; submissions: RawSubmission[] }[] }>("mod_assign_get_submissions", { assignmentids });
  }

  /** Grades already in Moodle for these assignments (by any grader). A grade of -1 means none. */
  assignGrades(assignmentids: number[]) {
    return this.call<{ assignments: { assignmentid: number; grades: { userid: number; grade: string; grader?: number; timemodified?: number }[] }[] }>("mod_assign_get_grades", { assignmentids });
  }

  /** One student's submission as the grader sees it (with the group's submission in team assignments). */
  submissionFor(assignid: number, userid: number, groupid?: number) {
    return this.call<SubmissionStatus>("mod_assign_get_submission_status", groupid ? { assignid, userid, groupid } : { assignid, userid });
  }

  /** Saves a grade and feedback comment. Only called after the staff member confirms; applytoall = the whole group. `files`: a draft area that becomes the whole list of feedback files (staff/attach.ts). */
  saveGrade(assignmentid: number, userid: number, grade: number, comment: string, applytoall: boolean, files?: number) {
    return this.call("mod_assign_save_grade", {
      assignmentid, userid, grade, attemptnumber: -1, addattempt: 0, workflowstate: "", applytoall: applytoall ? 1 : 0,
      plugindata: { assignfeedbackcomments_editor: { text: comment, format: 2 }, ...(files ? { files_filemanager: files } : {}) },
    });
  }

  /** A reply to one post of a discussion (mod_forum_add_discussion_post). The message is HTML. */
  replyPost(postid: number, subject: string, message: string) {
    return this.call<{ postid: number }>("mod_forum_add_discussion_post", { postid, subject, message, options: [{ name: "discussionsubscribe", value: 1 }] });
  }

  /** A new discussion in a forum (the course announcements forum for announcements). */
  addDiscussion(forumid: number, subject: string, message: string) {
    return this.call<{ discussionid: number }>("mod_forum_add_discussion", { forumid, subject, message, options: [{ name: "discussionsubscribe", value: 1 }] });
  }
}

export interface SubmissionStatus {
  lastattempt?: { submission?: RawSubmission; teamsubmission?: RawSubmission };
  feedback?: { plugins?: { type: string; fileareas?: { area?: string; files?: { filename: string; fileurl: string }[] }[] }[] };
}
export interface RawSubmission {
  userid: number; status: string; groupid?: number; timemodified?: number;
  plugins?: { type: string; editorfields?: { text: string }[]; fileareas?: { files?: { filename: string; fileurl: string }[] }[] }[];
}
