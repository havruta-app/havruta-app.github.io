/**
 * Address check before connecting: no token, no personal data.
 *
 * Moodle answers tool_mobile_get_public_config without a login and with CORS allowed
 * (lib/ajax/service-nologin.php, allowcorsrequests: true). From it we learn that the address is a
 * Moodle site the browser can reach, whether the Moodle app service is on, how the app is set to log
 * in (typeoflogin 1 = in the app, 2 = through the browser, 3 = embedded browser), the canonical
 * address and maintenance mode. login/token.php and webservice/rest/server.php are then called
 * without credentials: a JSON error from them proves the browser can reach them too.
 */
export type PrecheckStep = "url" | "reach" | "mobile" | "login" | "token" | "rest";
export type PrecheckCode =
  | "OK" | "NOT_HTTPS" | "BAD_URL" | "UNREACHABLE" | "NOT_MOODLE" | "WS_OFF" | "MOBILE_OFF" | "MAINTENANCE" | "BLOCKED";
export interface PrecheckResult { step: PrecheckStep; status: "ok" | "warn" | "fail"; code: PrecheckCode; detail?: string }
export interface PublicConfig {
  wwwroot?: string; httpswwwroot?: string; enablewebservices?: number; enablemobilewebservice?: number;
  typeoflogin?: number; launchurl?: string; maintenanceenabled?: number; tool_mfa_enabled?: boolean;
  /** Login buttons of the institution's own sign-in, when it has one. */
  identityproviders?: { name?: string; url?: string }[];
  /** 0: the username and password form is hidden (Moodle 4.x). */
  showloginform?: number;
  release?: string;
}
export interface PrecheckReport { results: PrecheckResult[]; config?: PublicConfig; loginType?: "app" | "browser" | "embedded" }

const LOGIN_TYPES = { 1: "app", 2: "browser", 3: "embedded" } as const;

export function checkUrl(raw: string): PrecheckResult {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { step: "url", status: "fail", code: "BAD_URL" }; }
  if (u.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return { step: "url", status: "fail", code: "NOT_HTTPS" };
  return { step: "url", status: "ok", code: "OK" };
}

function base(siteUrl: string, proxyUrl?: string) {
  const site = siteUrl.trim().replace(/\/+$/, "");
  return proxyUrl ? `${proxyUrl.replace(/\/+$/, "")}/?target=${encodeURIComponent(site)}&path=` : site;
}

export async function precheck(siteUrl: string, opts: { proxyUrl?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Promise<PrecheckReport> {
  const f = opts.fetchImpl ?? fetch;
  const results: PrecheckResult[] = [checkUrl(siteUrl)];
  if (results[0].status === "fail") return { results };
  const b = base(siteUrl, opts.proxyUrl);
  const timed = (url: string, init?: RequestInit) => {
    const ctl = new AbortController();
    const id = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 12000);
    return f(url, { ...init, signal: ctl.signal }).finally(() => clearTimeout(id));
  };

  let config: PublicConfig | undefined;
  try {
    const res = await timed(`${b}/lib/ajax/service-nologin.php?info=tool_mobile_get_public_config&lang=en`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify([{ index: 0, methodname: "tool_mobile_get_public_config", args: {} }]),
    });
    const body = await res.json().catch(() => null);
    const first = Array.isArray(body) ? body[0] : null;
    if (first && first.error === false && first.data) config = first.data as PublicConfig;
    else results.push({ step: "reach", status: "fail", code: "NOT_MOODLE", detail: res.ok ? undefined : `HTTP ${res.status}` });
  } catch {
    // A browser reports a wrong address, no network and a CORS refusal the same way.
    results.push({ step: "reach", status: "fail", code: "UNREACHABLE" });
    return { results };
  }
  if (!config) return { results, config };
  results.push({ step: "reach", status: "ok", code: "OK", detail: config.wwwroot ? new URL(config.wwwroot).host : undefined });

  if (config.maintenanceenabled) results.push({ step: "mobile", status: "warn", code: "MAINTENANCE" });
  else if (!config.enablewebservices) results.push({ step: "mobile", status: "fail", code: "WS_OFF" });
  else if (!config.enablemobilewebservice) results.push({ step: "mobile", status: "fail", code: "MOBILE_OFF" });
  else results.push({ step: "mobile", status: "ok", code: "OK" });

  const loginType = LOGIN_TYPES[(config.typeoflogin ?? 0) as 1 | 2 | 3];
  results.push({ step: "login", status: loginType ? "ok" : "warn", code: "OK", detail: loginType ?? "?" });

  const probe = async (step: "token" | "rest", url: string, body: string) => {
    try {
      const res = await timed(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
      const j = await res.json().catch(() => null);
      results.push(j ? { step, status: "ok", code: "OK" } : { step, status: "warn", code: "NOT_MOODLE", detail: `HTTP ${res.status}` });
    } catch {
      results.push({ step, status: "fail", code: "BLOCKED" });
    }
  };
  await probe("token", `${b}/login/token.php`, "service=moodle_mobile_app");
  await probe("rest", `${b}/webservice/rest/server.php?moodlewsrestformat=json`, "wsfunction=core_webservice_get_site_info&moodlewsrestformat=json");
  return { results, config, loginType };
}

/** What the connect screen should suggest, from the worst result. */
export function precheckAdvice(r: PrecheckReport): PrecheckCode | "PASSWORD_LOGIN" | "BROWSER_LOGIN" | "RELOGIN" {
  const bad = r.results.find((x) => x.status === "fail");
  if (bad) return bad.code;
  if (r.loginType === "app") return "RELOGIN";
  return "BROWSER_LOGIN";
}
