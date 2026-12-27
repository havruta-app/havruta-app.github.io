/** The address a student types or pastes for their Moodle, and a way to tell us that ours is wrong. */
const ISSUES = "https://github.com/havruta-app/havruta-app.github.io/issues/new";

/** A page copied from the address bar ("…/my/courses.php", "…/login/index.php?x=1") becomes the address of the site. */
export function moodleRoot(typed: string): string {
  const s = typed.trim();
  if (!/^https?:\/\/[^/]+\.[^/]+/i.test(s)) return s;
  return s.replace(/[?#].*$/, "").replace(/\/(my|login|course|mod|user|grade|calendar|message|admin)(\/.*)?$/i, "").replace(/\/index\.php$/i, "").replace(/\/+$/, "");
}

/** A ready issue on GitHub: the institution and the address only. The student sees it there before anything is sent. */
export function addressIssueUrl(institutionId: string, site: string): string {
  let at = "";
  try { const u = new URL(moodleRoot(site)); at = u.origin + u.pathname.replace(/\/$/, ""); } catch { /* nothing usable was typed */ }
  return `${ISSUES}?${new URLSearchParams({ title: `Moodle address: ${institutionId}`, body: `Institution: ${institutionId}\nAddress tried: ${at || "-"}\nThe address that works in my browser: ` })}`;
}
