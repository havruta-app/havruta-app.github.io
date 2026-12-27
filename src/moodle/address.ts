/** A way to tell us that our address for a Moodle is wrong. */
import { moodleRoot } from "./institutions";

const ISSUES = "https://github.com/havruta-app/havruta-app.github.io/issues/new";

/** A ready issue on GitHub: the institution and the address only. The student sees it there before anything is sent. */
export function addressIssueUrl(institutionId: string, site: string): string {
  let at = "";
  try { const u = new URL(moodleRoot(site)); at = u.origin + u.pathname.replace(/\/$/, ""); } catch { /* nothing usable was typed */ }
  return `${ISSUES}?${new URLSearchParams({ title: `Moodle address: ${institutionId}`, body: `Institution: ${institutionId}\nAddress tried: ${at || "-"}\nThe address that works in my browser: ` })}`;
}
