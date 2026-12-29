/** Two or more devices of one student, in one test: a Dropbox and a Nostr relay that live in this process. Nothing leaves this machine. */
import type { Browser, BrowserContextOptions, Page, Route, WebSocketRoute } from "@playwright/test";
import { expect } from "./fixtures";

export class Bench {
  files = new Map<string, { bytes: Buffer; rev: string }>(); /** Every file that was written, in order, with the device. */ writes: { path: string; by: string }[] = []; /** Every request to the cloud or a relay. */ asked: string[] = []; offline = new Set<string>(); /** No cloud, but live messages arrive. */ noCloud = new Set<string>();
  private n = 0; private socks = new Set<{ ws: WebSocketRoute; subs: Map<string, { kinds?: number[] }[]> }>();
  json<T>(path: string): T { return JSON.parse(this.files.get(path.toLowerCase())!.bytes.toString("utf8")) as T; }

  async device(browser: Browser, name: string, o: BrowserContextOptions = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block", baseURL: "http://localhost:4180/", ...o }); await this.join(context, name);
    const page = await context.newPage(), errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`)); page.on("console", (m) => { if (m.type() === "error" && !/net::ERR_|Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
    await page.addInitScript(() => { try { if (!localStorage.getItem("havruta.lang")) localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1"); } catch { /* storage is blocked */ }
      // The sign-in window answers at once, without opening anything outside.
      const open = window.open.bind(window); window.open = ((u: string, ...x: string[]) => { if (!/^https:\/\/www\.dropbox\.com\//.test(String(u))) return open(u, ...x); const state = new URL(u).searchParams.get("state"); setTimeout(() => window.postMessage({ type: "havruta:oauth", state, code: "c" }, location.origin), 50); return { closed: false } as Window; }) as typeof window.open;
    });
    return { context, page, errors, name };
  }
  async join(context: Awaited<ReturnType<Browser["newContext"]>>, by: string) {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "Dropbox-API-Result" }, json = (r: Route, x: unknown, status = 200) => r.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(x) });
    await context.route(/^https:\/\/(?!localhost)/, (r) => (new URL(r.request().url()).hostname.endsWith("dropboxapi.com") ? r.fallback() : r.abort()));
    await context.route(/^https:\/\/(api|content)\.dropboxapi\.com\//, async (r) => {
      const q = r.request(), path = new URL(q.url()).pathname; if (q.method() === "OPTIONS") return r.fulfill({ status: 200, headers: cors });
      this.asked.push(`${by} ${path}`); if (this.offline.has(by) || this.noCloud.has(by)) return r.abort("internetdisconnected");
      const arg = JSON.parse(q.headers()["dropbox-api-arg"] ?? (path.startsWith("/2/files") ? q.postData() : null) ?? "{}") as { path?: string; mode?: string | { update?: string } }, key = (arg.path ?? "").toLowerCase(), f = this.files.get(key);
      if (path === "/oauth2/token") return json(r, { access_token: "t", expires_in: 14400, refresh_token: "r" }); if (path === "/2/auth/token/revoke") return json(r, null); if (path === "/2/users/get_current_account") return json(r, { name: { display_name: "Student" } });
      if (path === "/2/files/download") return f ? r.fulfill({ status: 200, headers: { ...cors, "Dropbox-API-Result": JSON.stringify({ rev: f.rev }) }, body: f.bytes }) : json(r, { error_summary: "path/not_found/" }, 409);
      if (path === "/2/files/upload") {
        const update = typeof arg.mode === "object" ? arg.mode.update : undefined; if ((arg.mode === "add" && f) || (update && f?.rev !== update)) return json(r, { error_summary: "path/conflict/file/" }, 409);
        const rev = `r${++this.n}`; this.files.set(key, { bytes: q.postDataBuffer() ?? Buffer.alloc(0), rev }); this.writes.push({ path: key, by }); return json(r, { rev, path_display: arg.path });
      }
      if (path === "/2/files/delete_v2") return this.files.delete(key) ? json(r, {}) : json(r, { error_summary: "path_lookup/not_found/" }, 409);
      if (path === "/2/files/get_metadata") return f ? json(r, { rev: f.rev, size: f.bytes.length }) : json(r, { error_summary: "path/not_found/" }, 409);
      if (/list_folder/.test(path)) return json(r, { entries: [], has_more: false, cursor: "c" });
      return json(r, { error_summary: "path/not_found/" }, 409);
    });
    await context.routeWebSocket(/^wss:/, (ws) => {
      this.asked.push(`${by} relay`); const me = { ws, subs: new Map<string, { kinds?: number[] }[]>() }; this.socks.add(me); ws.onClose(() => { this.socks.delete(me); });
      ws.onMessage((m) => {
        const [k, a, ...rest] = JSON.parse(String(m)) as [string, never, ...{ kinds?: number[] }[]];
        if (k === "REQ") { me.subs.set(a, rest); ws.send(JSON.stringify(["EOSE", a])); } else if (k === "CLOSE") me.subs.delete(a);
        else if (k === "EVENT") { const e = a as { id: string; kind: number }; ws.send(JSON.stringify(["OK", e.id, true, ""])); if (!this.offline.has(by)) for (const s of this.socks) for (const [id, l] of s.subs) if (l.some((x) => x.kinds?.includes(e.kind))) s.ws.send(JSON.stringify(["EVENT", id, e])); }
      });
    });
  }
}
/** Rows straight into (or out of) the app's own database. */
export const put = (page: Page, table: string, rows: unknown[]) => page.evaluate(async ([t, l]) => {
  const db: IDBDatabase = await new Promise((ok, no) => { const q = indexedDB.open("havruta"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  await new Promise<void>((ok, no) => { const x = db.transaction(t as string, "readwrite"); for (const r of l as unknown[]) x.objectStore(t as string).put(r); x.oncomplete = () => ok(); x.onerror = () => no(x.error); }); db.close();
}, [table, rows] as const);
export const all = <T,>(page: Page, table: string): Promise<T[]> => page.evaluate(async (t) => {
  const db: IDBDatabase = await new Promise((ok, no) => { const q = indexedDB.open("havruta"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  return new Promise((ok) => { const g = db.transaction(t).objectStore(t).getAll(); g.onsuccess = () => { ok(g.result as never); db.close(); }; });
}, table);
const KEY = { key: "settings.dropboxAppKey", value: "app", updatedAt: 1 };
export const PIN = "sod-1234-x";

/** A person who only chose a code. */
export async function fresh(page: Page) {
  await page.goto("./#/connect"); const pin = page.locator('input[autocomplete="new-password"]'), begin = page.getByRole("button", { name: /חברו את ה/ }).first();
  await expect(pin.first().or(begin).first()).toBeVisible({ timeout: 20_000 }); if (!(await pin.first().isVisible())) await begin.click();
  const here = page.getByRole("button", { name: /להתחבר עכשיו מהטלפון/ }); await expect(pin.first().or(here).first()).toBeVisible(); if (await here.isVisible()) await here.click();
  await pin.first().fill(PIN); await pin.nth(1).fill(PIN); await pin.nth(1).press("Enter"); await expect(pin).toHaveCount(0, { timeout: 20_000 });
}
/** A first device: a new code, and Dropbox connected in Settings. */
export async function first(page: Page) {
  await fresh(page); await put(page, "kv", [KEY]); await page.goto("./#/settings"); await page.reload(); await unlock(page);
  await page.evaluate(() => { sessionStorage.setItem("havruta.scrollTo", "set-cloud"); location.hash = "#/"; location.hash = "#/settings"; });
  const box = page.locator("#set-cloud"); await box.getByRole("radio", { name: /Dropbox/ }).click(); await box.getByRole("button", { name: /התחברות ל/ }).click();
  await expect(box.getByText(/מחובר:/).first()).toBeVisible({ timeout: 20_000 }); if (!(await page.locator("[data-sync-pill]").count())) await box.getByRole("button", { name: "סנכרון עכשיו" }).click();
  await expect(page.locator('[data-sync-pill="synced"]:visible').first()).toBeVisible({ timeout: 20_000 });
}
export async function unlock(page: Page, pin = PIN) { const f = page.locator('input[autocomplete="current-password"]'); await f.fill(pin); await f.press("Enter"); await expect(f).toHaveCount(0, { timeout: 20_000 }); }
/** Another device: restores from Dropbox with the same code, and is given a name. */
export async function another(page: Page, name: string, office = false) {
  await page.goto("./"); await expect(page.locator("#main")).toBeVisible({ timeout: 20_000 }); await put(page, "kv", [KEY]); await page.goto("./#/connect"); await page.reload();
  const begin = page.getByRole("button", { name: /חברו את ה/ }).first(), other = page.getByRole("button", { name: "שחזור מהענן שלי" }).or(page.getByRole("button", { name: /להתחבר עכשיו מהטלפון/ })).first();
  await expect(begin.or(other).first()).toBeVisible({ timeout: 20_000 }); if (await begin.isVisible()) await begin.click(); await expect(other).toBeVisible();
  const here = page.getByRole("button", { name: /להתחבר עכשיו מהטלפון/ }); if (await here.isVisible()) await here.click();
  const restore = page.getByRole("button", { name: "שחזור מהענן שלי" }); if (await restore.isVisible()) await restore.click(); await page.getByRole("button", { name: "Dropbox" }).click();
  const setup = page.locator("[data-device-setup]"); await expect(setup).toBeVisible({ timeout: 20_000 }); await setup.getByLabel("שם המכשיר").fill(name); if (office) await setup.getByRole("checkbox").click();
  await unlock(page); await expect(page.locator('[data-sync-pill="synced"]:visible').first()).toBeVisible({ timeout: 20_000 });
}
/** Settings, at one row of it, the way the rest of the app gets there. */
export const toFold = async (page: Page, id: string) => { await page.evaluate((i) => { sessionStorage.setItem("havruta.scrollTo", `set-${i}`); location.hash = "#/"; location.hash = "#/settings"; }, id); await expect(page.locator(`#set-${id}-body`)).toBeVisible({ timeout: 15_000 }); };
export const toSettings = async (page: Page) => { await page.evaluate(() => { sessionStorage.setItem("havruta.scrollTo", "set-devices"); location.hash = "#/"; location.hash = "#/settings"; }); await expect(page.locator("[data-my-devices]")).toBeVisible({ timeout: 15_000 }); };
