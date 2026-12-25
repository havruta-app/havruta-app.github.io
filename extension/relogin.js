/**
 * Some Moodle sites (Haifa) give the app its key only right after a fresh login, and answer everyone else with an error
 * page: a student who is already logged in, and also one who is not logged in at all. Then the login is renewed by itself, in the same tab the student opened:
 * first through the university's login, which usually passes without a question, and if that is not enough by logging
 * out of Moodle and in again. Each step happens once, so it always ends.
 */
import { ssoPath } from "./session.js";

/**
 * What to do now. `at`: "blocked" (the error page of the app login), "home" (logged in, but Moodle went to the home page
 * instead of handing the key over) or "out" (a page after the logout). Answers "launch", "sso", "logout", "fail" or null.
 */
export function nextStep(req, at, { sso = false, logout = false } = {}) {
  // Straight to the login: the app login of such a site shows its error to someone who is logged out too.
  if (req.step === "logout") return at === "blocked" ? null : sso ? "sso" : "launch";
  if (at === "out") return null;
  // A login that was really made just now (after a logout, or by someone who was not logged in) but ended on the home page.
  const fresh = req.step === "last" || (req.step === "sso" && req.out);
  if (at === "home" && (!req.step || fresh) && !req.homed) return "launch";
  // An error right after a new login: this site refuses everyone.
  if (fresh) return "fail";
  if (at === "blocked" && !req.step && !req.homed && sso) return "sso";
  return logout && !req.homed ? "logout" : "fail";
}

export const launchUrl = (req) => `${req.siteUrl}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${req.passport}&urlscheme=moodlemobile`;

/** The university's login of this site, coming back to the app login. Links with a one-time key are of no use here. */
export function ssoBack(req, path) {
  const clean = path && ssoPath(req.siteUrl, `${req.siteUrl}${path}`);
  if (!clean?.startsWith("/auth/") || clean.startsWith("/auth/oauth2/")) return null;
  const u = new URL(`${req.siteUrl}${clean}`);
  u.searchParams.set("wants", launchUrl(req));
  return u.href;
}

/** Moodle's own logout link, only of this site. */
export function logoutUrl(siteUrl, href) {
  try {
    const u = new URL(href), s = new URL(siteUrl);
    return u.origin === s.origin && u.pathname === `${s.pathname.replace(/\/+$/, "")}/login/logout.php` && /^\w+$/.test(u.searchParams.get("sesskey") ?? "") ? u.href : null;
  } catch { return null; }
}
/** Which page of the site this is, as far as these steps care. */
export function pageKind(siteUrl, url) {
  try {
    const u = new URL(url), s = new URL(siteUrl), root = s.pathname.replace(/\/+$/, "");
    if (u.origin !== s.origin || !u.pathname.startsWith(`${root}/`)) return null;
    const p = u.pathname.slice(root.length);
    return p === "/admin/tool/mobile/launch.php" ? "launch" : /^\/(index\.php|my\/(index\.php|courses\.php)?)?$/.test(p) ? "home" : p === "/login/logout.php" ? null : "other";
  } catch { return null; }
}
