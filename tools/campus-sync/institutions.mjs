/**
 * Does every Moodle address on the connect screen still answer, and does it let apps in? Part of the weekly check.
 * Reads the site's public settings, the ones the app itself reads before connecting. No login, one request at a time per site.
 * It only reports. Universities often block cloud servers, so anything short of a clear answer is "unclear".
 */
export const PROBE = "/lib/ajax/service-nologin.php?info=tool_mobile_get_public_config&lang=en";
const UA = "Mozilla/5.0 (compatible; moodle-address-check)";
const BODY = JSON.stringify([{ index: 0, methodname: "tool_mobile_get_public_config", args: {} }]);

/** → { state: "app" | "browser" | "broken" | "unclear", why }. app: gives a key to apps. browser: a working Moodle that doesn't. */
export async function checkMoodle(base, fetchImpl = fetch) {
  const get = (path, o = {}) => fetchImpl(base + path, { redirect: "follow", signal: AbortSignal.timeout(20_000), ...o, headers: { "user-agent": UA, ...o.headers } });
  try {
    const r = await get(PROBE, { method: "POST", headers: { "content-type": "application/json" }, body: BODY });
    if (r.status === 404 || r.status === 410) {
      const login = await get("/login/index.php"); // an old Moodle may lack only the first page
      await login.body?.cancel?.().catch(() => {});
      return login.status === 404 || login.status === 410 ? { state: "broken", why: `HTTP ${login.status}` } : { state: "unclear", why: "no public settings page" };
    }
    if (!r.ok) return { state: "unclear", why: `HTTP ${r.status}` };
    const answer = (await r.json().catch(() => null))?.[0], d = answer?.data;
    if (!answer) return { state: "unclear", why: "the answer is not from Moodle" };
    if (!d) return { state: "browser", why: "apps are not supported" };
    if (d.maintenanceenabled) return { state: "unclear", why: "under maintenance" };
    return Number(d.enablewebservices) && Number(d.enablemobilewebservice) ? { state: "app", why: "" } : { state: "browser", why: "apps are turned off" };
  } catch (e) {
    const code = [e?.cause?.code, e?.name].find((x) => typeof x === "string") ?? "error";
    return code === "ENOTFOUND" ? { state: "broken", why: "the address no longer exists" } : { state: "unclear", why: code };
  }
}

const SAY = { app: "works with an app key", browser: "Moodle answers, no app key", broken: "BROKEN", unclear: "unclear" };
export async function checkInstitutions({ fetch: f, list, limit = 4 } = {}) {
  const { INSTITUTIONS, resolveBaseUrl } = await import("../../src/moodle/institutions.ts");
  const todo = (list ?? INSTITUTIONS).filter((i) => i.baseUrl).map((i) => ({ id: i.id, verified: i.verified, url: resolveBaseUrl(i) })), rows = [];
  const next = todo.entries();
  await Promise.all(Array.from({ length: limit }, async () => { for (const [n, x] of next) rows[n] = { ...x, ...(await checkMoodle(x.url, f)) }; }));
  // Most of them gone in one day is this server's own network, not the universities.
  if (rows.length > 2 && rows.filter((r) => r.state === "broken").length > rows.length / 2) for (const r of rows) if (r.state === "broken") Object.assign(r, { state: "unclear", why: "this server's network?" });
  const say = (r) => `${r.id}: ${r.url} (${r.why})`;
  return {
    rows,
    problems: rows.filter((r) => r.state === "broken").map(say), unclear: rows.filter((r) => r.state === "unclear").map(say),
    table: ["| Institution | Address | Now | Confirmed in the list |", "|---|---|---|---|", ...rows.map((r) => `| ${r.id} | ${r.url} | ${SAY[r.state]}${r.why ? ` (${r.why})` : ""} | ${r.verified ? "yes" : "no"} |`)].join("\n"),
  };
}
