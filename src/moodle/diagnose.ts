/**
 * Moodle connection check: tries every read call Havruta uses against the user's real site and
 * builds a report the user can share. The report has no token, names, course titles or content:
 * only which calls work, error codes, counts and timings.
 */
import { db, type Account } from "../db/db";
import { clientFor } from "./sync";
import type { MoodleClient } from "./client";
import { classifyRoles, roleFromAdminOptions } from "./roles";

export interface CheckResult { id: string; fn: string; ok: boolean; listed?: boolean; detail: string; ms: number }

async function timed<T>(fn: () => Promise<T>): Promise<{ value?: T; error?: string; ms: number }> {
  const t0 = performance.now();
  try { return { value: await fn(), ms: Math.round(performance.now() - t0) }; }
  catch (e) {
    const err = e as { code?: string; message?: string; debuginfo?: string };
    const base = err.code && err.code !== err.message ? `${err.code}: ${err.message}` : err.message ?? String(e);
    return { error: err.debuginfo ? `${base} (${err.debuginfo.slice(0, 200)})` : base, ms: Math.round(performance.now() - t0) };
  }
}

export async function diagnose(account: Account, onStep?: (r: CheckResult) => void): Promise<{ results: CheckResult[]; meta: Record<string, string> }> {
  const results: CheckResult[] = [];
  const push = (r: CheckResult) => { results.push(r); onStep?.(r); };
  const client: MoodleClient = await clientFor(account);
  const meta: Record<string, string> = { app: __APP_VERSION__, site: new URL(account.siteUrl).host, institution: account.institutionId, browser: navigator.userAgent.replace(/\(.*?\)/g, "").trim().slice(0, 120) };

  const info = await timed(() => client.call<{ release?: string; version?: string; functions: { name: string }[]; userid: number }>("core_webservice_get_site_info"));
  if (!info.value) {
    push({ id: "siteinfo", fn: "core_webservice_get_site_info", ok: false, detail: info.error ?? "", ms: info.ms });
    return { results, meta };
  }
  const listed = new Set(info.value.functions.map((f) => f.name));
  meta.release = info.value.release ?? "?";
  meta.functionsAvailable = String(listed.size);
  push({ id: "siteinfo", fn: "core_webservice_get_site_info", ok: true, listed: true, detail: `Moodle ${meta.release}`, ms: info.ms });

  const courses = await timed(() => client.courses(info.value!.userid));
  const ids = courses.value?.map((c) => c.id) ?? [];
  push({ id: "courses", fn: "core_enrol_get_users_courses", ok: !!courses.value, listed: listed.has("core_enrol_get_users_courses"), detail: courses.value ? `${ids.length} courses` : courses.error!, ms: courses.ms });
  const first = ids[0];

  const run = async (id: string, fn: string, call: () => Promise<unknown>, describe: (v: any) => string) => {
    if (!listed.has(fn)) { push({ id, fn, ok: false, listed: false, detail: "not in this site's mobile service", ms: 0 }); return; }
    const r = await timed(call);
    push({ id, fn, ok: r.error === undefined, listed: true, detail: r.error ?? describe(r.value), ms: r.ms });
  };

  if (first !== undefined) {
    await run("contents", "core_course_get_contents", () => client.contents(first), (v) => `${v.length} sections, ${v.reduce((n: number, s: { modules: unknown[] }) => n + s.modules.length, 0)} items`);
    await run("enrolled", "core_enrol_get_enrolled_users", () => client.enrolledUsers(first), (v) => `${v.length} participants, roles ${v.some((u: { roles?: unknown[] }) => u.roles?.length) ? "visible" : "hidden"}`);
    await run("profiles", "core_user_get_course_user_profiles", () => client.myCourseProfiles(info.value!.userid, [first]), (v) => `${v.length} profile, roles ${v[0]?.roles?.length ? "visible" : "hidden"}`);
    await run("admin", "core_course_get_user_administration_options", () => client.administrationOptions([first]), (v) => `${v.courses?.[0]?.options?.filter((o: { available: boolean }) => o.available).length ?? 0} options`);
  }
  // Roles per course, as Moodle reports them, and how Havruta classifies them. Courses appear as #1, #2…, without names.
  if (ids.length) {
    const t0 = performance.now();
    try {
      const perms = listed.has("core_course_get_user_administration_options") ? await client.administrationOptions(ids.slice(0, 12)).catch(() => null) : null;
      const lines: string[] = [];
      let staff = 0;
      for (const [i, id] of ids.slice(0, 12).entries()) {
        const [p] = await client.myCourseProfiles(info.value!.userid, [id]).catch(() => [undefined]);
        const labels = (p?.roles ?? []).map((r) => r.shortname + (r.name && r.name !== r.shortname ? `/${r.name}` : "")).join("+") || "none";
        const byName = classifyRoles(p?.roles ?? []);
        const opts = perms?.courses.find((c) => c.id === id)?.options.filter((o) => o.available).map((o) => o.name) ?? [];
        const byPerm = perms ? roleFromAdminOptions(perms.courses.find((c) => c.id === id)?.options ?? []) : "?";
        const final = byName === "staff" || byPerm === "staff" ? "staff" : byName;
        if (final === "staff") staff++;
        lines.push(`#${i + 1} ${labels} → ${final}${opts.length ? ` [${opts.join(",")}]` : ""}`);
      }
      // What Havruta has saved (the dashboard uses this), to spot a sync that never stored the roles.
      const saved = await db.courses.where("accountId").equals(account.id).toArray();
      const savedLine = ids.slice(0, 12).map((id, i) => `#${i + 1} ${saved.find((c) => c.moodleId === id)?.role ?? "not saved"}`).join(" | ");
      const mismatch = ids.slice(0, 12).some((id, i) => (saved.find((c) => c.moodleId === id)?.role === "staff") !== lines[i].includes("→ staff"));
      push({ id: "roles", fn: "course roles", ok: !mismatch, listed: true, detail: `${staff} staff of ${Math.min(ids.length, 12)} · ${lines.join(" | ")} · saved in Havruta: ${savedLine}${mismatch ? " · MISMATCH: sync again" : ""}`, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      push({ id: "roles", fn: "course roles", ok: false, listed: true, detail: String((e as Error).message), ms: Math.round(performance.now() - t0) });
    }
  }
  // Grades: counts only, never values.
  const studentCourse = (await db.courses.where("accountId").equals(account.id).toArray()).find((c) => c.role !== "staff");
  if (studentCourse) {
    await run("grades", "gradereport_user_get_grade_items", () => client.gradeItems(studentCourse.moodleId, info.value!.userid), (v) => {
      const items = (v.usergrades?.[0]?.gradeitems ?? []) as { itemtype: string; graderaw?: number | null; weightraw?: number }[];
      const leaves = items.filter((i) => i.itemtype === "mod" || i.itemtype === "manual");
      return `${leaves.length} items, ${leaves.filter((i) => i.graderaw !== null && i.graderaw !== undefined).length} graded, weights ${leaves.some((i) => typeof i.weightraw === "number") ? "shown" : "hidden"}, categories ${items.filter((i) => i.itemtype === "category").length}`;
    });
  }
  // Live calendar: whether the site allows export (the key itself is never reported).
  await run("calexport", "core_calendar_get_calendar_export_token", () => client.calendarExportToken(), (v) => (v?.token ? "export allowed" : "no key returned"));
  await run("assign", "mod_assign_get_assignments", () => client.assignments(ids), (v) => `${v.courses.reduce((n: number, c: { assignments: unknown[] }) => n + c.assignments.length, 0)} assignments`);
  const now = Math.floor(Date.now() / 1000);
  await run("calendar", "core_calendar_get_action_events_by_timesort", () => client.actionEvents(now - 86400, now + 120 * 86400), (v) => {
    const kinds = [...new Set(v.events.map((e: { modulename?: string }) => e.modulename ?? "other"))].join(", ");
    return `${v.events.length} upcoming (${kinds || "none"}) · request: ${v.variant}`;
  });
  const assignment = await db.assignments.where("courseId").startsWith(`${account.id}:`).first();
  if (assignment) await run("status", "mod_assign_get_submission_status", () => client.submissionStatus(assignment.assignId), (v) => `status: ${v.lastattempt?.submission?.status ?? "none"}`);
  for (const fn of ["mod_assign_save_submission", "mod_assign_submit_for_grading"]) {
    push({ id: fn, fn, ok: listed.has(fn), listed: listed.has(fn), detail: listed.has(fn) ? "available (not called: it would change your submission)" : "not in this site's mobile service", ms: 0 });
  }

  // Files: does the site let the browser download course files with the token?
  const withFile = (await db.sections.where("courseId").startsWith(`${account.id}:`).toArray()).flatMap((s) => s.modules.flatMap((m) => m.files ?? []))[0];
  if (withFile) {
    const r = await timed(async () => {
      const res = await fetch(client.fileUrl(withFile.fileurl), { method: "GET", headers: { range: "bytes=0-0" } });
      return `HTTP ${res.status}`;
    });
    push({ id: "file", fn: "pluginfile.php (course file)", ok: !r.error && /HTTP 2/.test(r.value ?? ""), detail: r.error ? `blocked from the browser (${r.error}); files still open in a new tab` : r.value!, ms: r.ms });
  }
  return { results, meta };
}

export function reportText(meta: Record<string, string>, results: CheckResult[]): string {
  return [
    "Havruta · Moodle check",
    ...Object.entries(meta).map(([k, v]) => `${k}: ${v}`),
    "",
    ...results.map((r) => `${r.ok ? "OK  " : "FAIL"} ${r.fn}${r.ms ? ` (${r.ms} ms)` : ""} — ${r.detail}`),
  ].join("\n");
}
