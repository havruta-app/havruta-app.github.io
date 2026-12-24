import { beforeEach, describe, expect, it, vi } from "vitest";
import * as F from "./fixtures/moodlePages";
import { classify, connectionCapabilities, probe } from "../src/moodle/capabilities";
// @ts-expect-error plain JS file of the extension
import * as X from "../extension/session.js";

const S = F.SITE, IDP = "https://login.idp.test/saml";
type Reply = { status?: number; url?: string; text?: string; json?: unknown; throws?: boolean };
const res = (r: Reply, url: string) => ({ ok: (r.status ?? 200) < 400, status: r.status ?? 200, url: r.url ?? url, headers: new Headers(), body: null, text: async () => r.text ?? "", json: async () => { if (r.json === undefined) throw new Error("not json"); return r.json; } });

/** A browser made of maps: storage, tabs, alarms, a clock that moves only when the code waits. */
function world() {
  const store = () => { const m = new Map<string, unknown>(); return { m, get: async (k: string | null) => (k === null ? Object.fromEntries(m) : m.has(k) ? { [k]: m.get(k) } : {}), set: async (o: object) => { for (const [k, v] of Object.entries(o)) m.set(k, v); }, remove: async (k: string | string[]) => { for (const x of [k].flat()) m.delete(x); } }; };
  const w = {
    logged: true, key: "Key1", time: 1_000_000, online: true, calls: [] as string[], granted: true, touch: true, noWindow: false,
    /** What the login tab does, by seconds since it opened. */
    login: (_s: number): { url?: string; status: string } | null => ({ url: IDP, status: "complete" }),
    tabs: new Map<number, { born: number; url: string }>(), log: [] as string[], sent: [] as { tab: number; state: string }[],
  };
  const local = store(), session = store(), alarms = new Map<string, object>();
  const chrome = {
    storage: { local, session },
    permissions: { contains: async () => w.granted, remove: async (o: { origins: string[] }) => { w.log.push(`revoke ${o.origins}`); return true; } },
    alarms: { get: async (n: string) => alarms.get(n), create: async (n: string, o: object) => { alarms.set(n, o); }, clear: async (n: string) => alarms.delete(n) },
    tabs: {
      create: async ({ url, active }: { url: string; active: boolean }) => { if (w.noWindow) throw new Error("no window"); const id = w.tabs.size + 100; w.tabs.set(id, { born: w.time, url }); w.log.push(`open ${url} ${active ? "front" : "behind"}`); return { id }; },
      get: async (id: number) => { const t = w.tabs.get(id)!; const s = w.login((w.time - t.born) / 1000); if (!s) throw new Error("closed"); return { id, ...s }; },
      update: async (id: number, o: { active?: boolean }) => { if (o.active) w.log.push(`front ${id}`); return {}; },
      remove: async (id: number) => { w.log.push(`close ${id}`); },
      sendMessage: async (tab: number, m: { state: string }) => { w.sent.push({ tab, state: m.state }); },
    },
  };
  const fetch = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url), path = u.pathname;
    w.calls.push(path + (u.searchParams.get("info") ?? ""));
    if (!w.online) throw new TypeError("offline");
    if (path === "/lib/ajax/service.php") {
      if (!w.logged) return res({ json: [{ error: true, exception: { errorcode: "servicerequireslogin" } }] }, url);
      if (u.searchParams.get("sesskey") !== w.key) return res({ json: [{ error: true, exception: { errorcode: "invalidsesskey" } }] }, url);
      const fn = u.searchParams.get("info");
      if (fn === "core_session_touch" && !w.touch) return res({ json: [{ error: true, exception: { errorcode: "invalidrecord" } }] }, url);
      return res({ json: [{ error: false, data: { fn, sent: JSON.parse(String(init.body))[0].args } }] }, url);
    }
    if (!w.logged) throw new TypeError("the login site is out of reach");
    return res({ text: F.home(w.key) }, url);
  };
  const s = X.createSessions({ chrome, fetch, now: () => w.time, sleep: async (ms: number) => { w.time += ms; }, online: () => w.online });
  return { w, s, local, session, alarms, chrome };
}
const connected = async () => { const x = world(); await x.s.add(S, { sesskey: "Key1", id: 42, fullname: "n" }, "/auth/saml2/login.php"); return x; };
const back = (after: number, x: ReturnType<typeof world>) => { x.w.login = (sec) => { if (sec < after) return { url: IDP, status: "complete" }; x.w.logged = true; x.w.key = "Key2"; return { url: `${S}/my/`, status: "complete" }; }; };

describe("what a Moodle allows", () => {
  const on = { enablewebservices: 1, enablemobilewebservice: 1 };
  it("chooses the way in by the site's public settings", () => {
    expect(classify({ ...on, typeoflogin: 2 } as never).recommendedMode).toBe("token_browser_sso");
    expect(classify({ ...on, typeoflogin: 3 } as never).recommendedMode).toBe("token_browser_sso");
    expect(classify({ ...on, typeoflogin: 1 } as never).recommendedMode).toBe("token_password");
    expect(classify({ ...on, typeoflogin: 1, identityproviders: [{ name: "SSO", url: "x" }] } as never).recommendedMode).toBe("token_legacy_rescue");
    expect(classify({ enablewebservices: 1, enablemobilewebservice: 0, typeoflogin: 1 } as never)).toMatchObject({ known: true, mobileEnabled: false, recommendedMode: "extension_session" });
    expect(classify({ enablewebservices: 0, enablemobilewebservice: 1 } as never).recommendedMode).toBe("extension_session");
    expect(classify(null)).toMatchObject({ known: false, recommendedMode: "token_browser_sso" });
  });
  it("asks without a login, and asks again only when there was no answer", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ error: false, data: { ...on, enablemobilewebservice: 0 } }])));
    expect((await probe("https://a.test/", { fetchImpl: f as never })).recommendedMode).toBe("extension_session");
    await probe("https://a.test", { fetchImpl: f as never });
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].credentials).toBe("omit");
    const bad = vi.fn(async () => { throw new TypeError("cors"); });
    expect((await probe("https://b.test", { fetchImpl: bad as never })).known).toBe(false);
    await probe("https://b.test", { fetchImpl: bad as never });
    expect(bad).toHaveBeenCalledTimes(2);
  });
  it("is honest about what session mode can't do", () => {
    expect(connectionCapabilities({ authMode: "extension-session" })).toMatchObject({ supportsDirectPhoneSync: false, supportsStaffGradeWriteback: false });
    expect(connectionCapabilities({})).toMatchObject({ supportsDirectPhoneSync: true });
  });
});

describe("what the extension agrees to read", () => {
  it("only known pages with plain parameters, on the approved site", () => {
    const ok = (u: string) => X.pageAllowed(S, u), sub = "https://uni.test/2025";
    expect(ok(`${S}/my/`) && ok(`${S}/course/view.php?id=7`) && ok(`${S}/mod/forum/discuss.php?d=3`)).toBe(true);
    for (const u of [`${S}/course/delete.php?id=7`, `${S}/course/view.php?id=7&sesskey=x`, `${S}/course/view.php?id=7&edit=on`, `${S}/login/logout.php`, "https://evil.test/my/", `${S}.evil.test/my/`, `https://a@moodle.college.test/my/`, "javascript:alert(1)", `${S}/course/view.php?id=<x>`]) expect(ok(u), u).toBe(false);
    expect(X.pageAllowed(sub, "https://uni.test/2025/my/")).toBe(true);
    expect(X.pageAllowed(sub, "https://uni.test/2026/my/")).toBe(false);
  });
  it("only Moodle's files", () => {
    expect(X.fileAllowed(S, `${S}/pluginfile.php/1/a.pdf`) && X.fileAllowed(S, `${S}/mod/resource/view.php?id=5&redirect=1`)).toBe(true);
    for (const u of [`${S}/user/edit.php`, `${S}/mod/resource/view.php?id=5&redirect=1&x=1`, "https://evil.test/pluginfile.php/1/a.pdf", `${S}/pluginfile.php/../login/logout.php`]) expect(X.fileAllowed(S, u), u).toBe(false);
  });
  it("only functions that read, and only for a connected and permitted site", async () => {
    const { s, w } = await connected();
    await expect(s.ajax(S, "core_user_update_users", {})).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    await expect(s.ajax("https://other.test", "core_session_touch", {})).rejects.toMatchObject({ code: "NOT_CONNECTED" });
    w.granted = false;
    await expect(s.ajax(S, "core_session_touch", {})).rejects.toMatchObject({ code: "NO_PERMISSION" });
    expect(w.calls).toEqual([]);
  });
  it("never lets the page key out", async () => {
    const { s, session } = await connected();
    const r = await s.html(S, `${S}/my/`);
    expect(r.html).toContain("מבוא לכלכלה");
    expect(r.html).not.toContain("Key1");
    expect(X.withoutKeys(F.loginPage())).not.toContain("tok123");
    expect(session.m.get(`sk:${S}`)).toBe("Key1");
  });
});

describe("who is logged in", () => {
  it("reads the name and number, and knows a login page and a guest", () => {
    expect(X.readIdentity(F.home("K9", 42))).toEqual({ sesskey: "K9", id: 42, fullname: "נועה לוי", wwwroot: S });
    expect(X.readIdentity(F.loginPage())).toBeNull();
    expect(X.readIdentity(F.home("K9", 1))).toBeNull();
  });
  it("finds the institution's login button on this site only, without its one-time key", () => {
    const html = F.loginPage(`<a class="btn" href="${S}/auth/oidc/?source=loginpage">כניסה לסטודנטים</a><a href="${S}/auth/oauth2/login.php?id=1&amp;wantsurl=%2F&amp;sesskey=zzz">Google</a><a href="https://evil.test/auth/saml2/login.php">x</a><a href="/auth/saml2/logout.php">y</a>`);
    expect(X.ssoLinks(S, html).map((l: { path: string }) => l.path)).toEqual(["/auth/oidc/?source=loginpage", "/auth/oauth2/login.php?id=1&wantsurl=%2F"]);
  });
});

describe("the login button used in the login tab", () => {
  it("is the address that leaves for the login site, not the one that comes back", () => {
    expect(X.ssoStart(S, `${S}/auth/saml2/login.php?wants=x`, IDP)).toBe("/auth/saml2/login.php?wants=x");
    expect(X.ssoStart(S, `${S}/auth/saml2/acs.php`, `${S}/my/`)).toBeNull();
    expect(X.ssoStart(S, `${S}/course/view.php`, IDP)).toBeNull();
    expect(X.ssoStart(S, `${S}/auth/oidc/`, "nonsense")).toBeNull();
  });
});

describe("a normal token first, if the site has one after all", () => {
  const T = "a".repeat(32), page = (rows: string) => ({ ok: true, url: `${S}/user/managetoken.php`, text: async () => `<table>${rows}</table>` });
  const run = async (links: Record<string, string | null>, rows = "", sig = true) => {
    const asked: string[] = [];
    const out = await X.rescueToken(S, {
      redirected: async (u: string) => { const p = new URL(u); asked.push(`${p.pathname}?${p.searchParams.get("service")}`); return links[p.pathname] ?? null; },
      get: async (u: string) => { asked.push(new URL(u).pathname); return page(rows); },
      decode: (l: string) => { if (l === "bad") throw new Error(); return { token: l, signature: "s" }; }, signed: () => sig, passport: () => "1",
    });
    return { out, asked };
  };
  it("tries the app page, then the old plugin, then the student's keys page", async () => {
    expect((await run({ "/admin/tool/mobile/launch.php": T })).out).toEqual({ token: T, via: "moodle_mobile_app" });
    expect((await run({ "/local/mobile/launch.php": T })).out).toEqual({ token: T, via: "local_mobile" });
    const last = await run({}, `<tr><td>${T}</td><td>Moodle mobile web service</td><td></td></tr>`);
    expect(last.out).toEqual({ token: T, via: "managetoken" });
    expect(last.asked).toEqual(["/admin/tool/mobile/launch.php?moodle_mobile_app", "/local/mobile/launch.php?local_mobile", "/user/managetoken.php"]);
  });
  it("takes no unsigned link, no other service's key and no switched-off one", async () => {
    expect((await run({ "/admin/tool/mobile/launch.php": T }, "", false)).out).toBeNull();
    expect((await run({ "/admin/tool/mobile/launch.php": "bad" }, `<tr><td>${T}</td><td>Exam system</td></tr><tr><td>${T}</td><td><span class="dimmed_text">Moodle mobile web service</span></td></tr>`)).out).toBeNull();
  });
});

describe("staying connected", () => {
  let x: Awaited<ReturnType<typeof connected>>;
  beforeEach(async () => { x = await connected(); });
  const ask = (who = {}) => x.s.ajax(S, "core_calendar_get_calendar_monthly_view", { a: 1 }, who);

  it("runs a timer only while a site wants it", async () => {
    expect(x.alarms.get(X.ALARM)).toEqual({ periodInMinutes: 20, delayInMinutes: 20 });
    await x.s.setKeepAlive(S, false);
    expect(x.alarms.size).toBe(0);
    await x.s.setKeepAlive(S, true);
    expect(x.alarms.size).toBe(1);
    await x.s.forget(S);
    expect([x.alarms.size, x.local.m.size, x.session.m.size]).toEqual([0, 0, 0]);
    expect(x.w.log).toEqual([`revoke ${S}/*`]);
  });
  it("touches the session, or reads the home page on a Moodle without that function", async () => {
    await x.s.keepAlive();
    expect(x.w.calls).toEqual(["/lib/ajax/service.phpcore_session_touch"]);
    x.w.touch = false; await x.s.keepAlive();
    expect(x.w.calls.at(-1)).toBe("/my/");
    x.w.calls.length = 0; x.w.online = false; await x.s.keepAlive();
    expect(x.w.calls).toEqual([]);
  });
  it("takes the new page key without opening a tab when only the key changed", async () => {
    x.w.key = "Key7";
    expect(await ask()).toMatchObject({ sent: { a: 1 } });
    expect(x.w.log).toEqual([]);
  });
  it("renews an ended login quietly in the background, through the institution's button, and asks again", async () => {
    x.w.logged = false; back(3, x);
    expect(await ask()).toMatchObject({ sent: { a: 1 } });
    expect(x.w.log).toEqual([`open ${S}/auth/saml2/login.php behind`, "close 100"]);
    expect([...x.session.m.keys()].some((k) => k.startsWith("tab:"))).toBe(false);
  });
  it("uses the home page when no button is known", async () => {
    x.local.m.set(`site:${S}`, { siteUrl: S, keepAlive: true, state: "ok" });
    x.w.logged = false; back(1, x); await ask();
    expect(x.w.log[0]).toBe(`open ${S}/my/ behind`);
  });
  it("opens one tab for many requests", async () => {
    x.w.logged = false; back(3, x);
    await Promise.all([ask(), ask(), ask()]);
    expect(x.w.log.filter((l) => l.startsWith("open"))).toHaveLength(1);
  });
  it("shows the login only for something the student asked for, then returns to Havruta", async () => {
    x.w.logged = false; back(60, x);
    await ask({ interactive: true, tabId: 5 });
    expect(x.w.log).toEqual([`open ${S}/auth/saml2/login.php behind`, "front 100", "front 5", "close 100"]);
    expect(x.w.sent).toEqual([{ tab: 5, state: "login" }, { tab: 5, state: "done" }]);
  });
  it("in the background gives up silently, says a login is needed and stops the timer", async () => {
    x.w.logged = false;
    await x.s.keepAlive();
    expect(x.w.log).toEqual([`open ${S}/auth/saml2/login.php behind`, "close 100"]);
    expect(await x.s.status(S)).toMatchObject({ state: "needs_reauth" });
    expect(x.alarms.size).toBe(0);
    await x.s.keepAlive();
    await expect(ask()).rejects.toMatchObject({ code: "NEEDS_LOGIN" });
    expect(x.w.tabs.size).toBe(1);
  });
  it("does not open tab after tab: two minutes between tries", async () => {
    x.w.logged = false;
    await expect(ask({ interactive: true, tabId: 5 })).rejects.toMatchObject({ code: "NEEDS_LOGIN" }); // three minutes went by
    expect(x.w.sent.at(-1)).toEqual({ tab: 5, state: "failed" });
    x.session.m.set(`cool:${S}`, { at: x.w.time, asked: true });
    await expect(ask({ interactive: true, tabId: 5 })).rejects.toMatchObject({ code: "NEEDS_LOGIN" });
    expect(x.w.tabs.size).toBe(1);
    x.w.time += 2 * 60_000; back(1, x);
    await ask({ interactive: true, tabId: 5 });
    expect(x.w.tabs.size).toBe(2);
  });
  it("a click right after a quiet failure may show the login", async () => {
    x.w.logged = false; await x.s.keepAlive();
    back(30, x); await ask({ interactive: true, tabId: 5 });
    expect(x.w.log.filter((l) => l.startsWith("front"))).toEqual(["front 101", "front 5"]);
  });
  it("comes back by itself after a login elsewhere in the browser", async () => {
    x.w.logged = false; await x.s.keepAlive();
    x.w.logged = true; x.w.key = "Key3";
    await ask();
    expect(await x.s.status(S)).toMatchObject({ state: "ok" });
    expect(x.alarms.size).toBe(1);
  });
  it("tells no network from no login, and a closed browser window from both", async () => {
    x.w.online = false;
    await expect(ask({ interactive: true })).rejects.toMatchObject({ code: "OFFLINE" });
    x.w.online = true; x.w.logged = false; x.w.noWindow = true;
    await expect(ask()).rejects.toMatchObject({ code: "NO_WINDOW" });
    expect(await x.s.status(S)).toMatchObject({ state: "ok" });
  });
  it("closes a tab left from before the browser stopped the extension", async () => {
    x.session.m.set(`tab:${S}`, 77); await x.s.sweep();
    expect(x.w.log).toEqual(["close 77"]);
  });
});

describe("the next token, when the last one ended", () => {
  const rescue = async () => ({ token: "t2" }), permitted = async () => true;
  it("uses the login the browser has, without opening anything", async () => {
    const { s, w } = world();
    expect(await X.nextToken(s, S, { tab: true, permitted, rescue })).toBe("t2");
    expect(w.log).toEqual([]);
  });
  it("lets the university log in again in a background tab, only when a tab may open", async () => {
    const x = world(); x.w.logged = false; back(3, x);
    await expect(X.nextToken(x.s, S, { tab: false, permitted, rescue })).rejects.toMatchObject({ code: "NEEDS_LOGIN" });
    expect(x.w.log).toEqual([]);
    expect(await X.nextToken(x.s, S, { tab: true, permitted, rescue })).toBe("t2");
    expect(x.w.log.some((l) => l.startsWith("front"))).toBe(false);
    expect(x.local.m.size, "a normal site does not become a session site").toBe(0);
  });
  it("never shows a login, and asks nothing of a site that was not approved", async () => {
    const x = world(); x.w.logged = false;
    await expect(X.nextToken(x.s, S, { tab: true, permitted, rescue })).rejects.toMatchObject({ code: "NEEDS_LOGIN" });
    expect(x.w.log.some((l) => l.startsWith("front"))).toBe(false);
    expect(x.w.log.at(-1)).toMatch(/^close/);
    const y = world();
    await expect(X.nextToken(y.s, S, { tab: true, permitted: async () => false, rescue })).rejects.toMatchObject({ code: "NO_PERMISSION" });
    expect(y.w.calls).toEqual([]);
  });
});
