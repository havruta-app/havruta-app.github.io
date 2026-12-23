/**
 * Before connecting: how does this Moodle let an app in? Read from the site's public settings
 * (tool_mobile_get_public_config, no login, nothing personal). See precheck.ts for the full address check.
 *
 * What launch.php does (admin/tool/mobile/launch.php, 3.5 to 4.5): with "typeoflogin" 2 or 3 it hands over a token to a
 * logged-in student. With 1 ("in the app") it does so only right after a login; to someone already logged in it shows
 * "plugin not enabled or configured". With web services or the mobile service off there is no token at all.
 */
import type { PublicConfig } from "./precheck";

export type ConnectMode = "token_browser_sso" | "token_password" | "token_legacy_rescue" | "extension_session";
export interface Capabilities {
  /** false: the site didn't answer (or not to a browser). Then the usual way is tried and the extension notices a refusal. */
  known: boolean;
  mobileEnabled: boolean;
  typeoflogin?: number;
  release?: string;
  recommendedMode: ConnectMode;
}

export function classify(c: PublicConfig | null): Capabilities {
  if (!c) return { known: false, mobileEnabled: true, recommendedMode: "token_browser_sso" };
  const mobileEnabled = !!c.enablewebservices && !!c.enablemobilewebservice;
  const own = !!c.identityproviders?.length || c.showloginform === 0;
  return {
    known: true, mobileEnabled, typeoflogin: c.typeoflogin, release: c.release,
    recommendedMode: !mobileEnabled ? "extension_session" : c.typeoflogin === 1 ? (own ? "token_legacy_rescue" : "token_password") : "token_browser_sso",
  };
}

const known = new Map<string, Promise<Capabilities>>();
export function probe(siteUrl: string, o: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Promise<Capabilities> {
  const site = siteUrl.trim().replace(/\/+$/, "");
  const had = known.get(site);
  if (had) return had;
  const p = (async () => {
    try {
      const res = await (o.fetchImpl ?? fetch)(`${site}/lib/ajax/service-nologin.php?info=tool_mobile_get_public_config`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", signal: AbortSignal.timeout(o.timeoutMs ?? 8000),
        body: JSON.stringify([{ index: 0, methodname: "tool_mobile_get_public_config", args: {} }]),
      });
      const first = (await res.json())?.[0];
      return classify(first?.error === false && first.data ? first.data as PublicConfig : null);
    } catch { return classify(null); }
  })();
  known.set(site, p);
  void p.then((c) => { if (!c.known) known.delete(site); });
  return p;
}

/** What works for an account, so a screen can explain instead of failing. */
export function connectionCapabilities(a?: { authMode?: string } | null) {
  const token = a?.authMode !== "extension-session";
  return { supportsDirectPhoneSync: token, supportsStaffGradeWriteback: token, supportsSubmission: token, supportsCalendarFeed: token };
}
