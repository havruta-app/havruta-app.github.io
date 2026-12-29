/**
 * One Google sign-in for both things Havruta can do there: the backup in the student's own Drive (drive.file: only files
 * Havruta made) and its own calendar (calendar.app.created: only the calendar it made). No mail permission is ever asked.
 * Google shows a checkbox for each; refusing the calendar still leaves the backup working.
 */
import { GCAL_SCOPE, syncToGoogle } from "../calendar/gcal";
import { setActiveProvider, syncNow } from ".";
import { adoptToken, DRIVE_SCOPE, gdrive, googleAccess, googleToken, refused } from "./gdrive";

export type GoogleStep = "signin" | "backup" | "calendar";
export interface GoogleResult { account: string; pulled: boolean; foreign: boolean; /** How many events were written. */ events: number | "denied" | "failed" }

export async function connectGoogle(o: { deadlinePrefix: string; again?: boolean; onStep?: (s: GoogleStep) => void }): Promise<GoogleResult> {
  o.onStep?.("signin");
  const both = `${DRIVE_SCOPE} ${GCAL_SCOPE}`, r = await (o.again ? googleAccess(both) : googleToken(both, "select_account"));
  if (!r.scope.includes(DRIVE_SCOPE)) throw new Error("NO_SHARE"); // shown as "a permission is missing"
  const account = await adoptToken(r);
  await setActiveProvider(gdrive.id);
  o.onStep?.("backup");
  const { pulled, foreign } = await syncNow(gdrive);
  let events: GoogleResult["events"] = "denied";
  if (r.scope.includes(GCAL_SCOPE)) {
    o.onStep?.("calendar");
    // The backup is already safe: a calendar hiccup must not look like the whole thing failed.
    try { events = (await syncToGoogle(r.token, { deadlinePrefix: o.deadlinePrefix, onCreated: () => syncNow(gdrive) })).written; } catch (e) { events = "failed"; if ((e as Error).message === "GCAL_401") await refused(r.token); console.warn("calendar", e); }
  }
  return { account, pulled, foreign: !!foreign, events };
}
