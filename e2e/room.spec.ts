import { expect, test, type Browser, type BrowserContext, type Page, type WebSocketRoute } from "@playwright/test";
import { pdf } from "./fixtures";

/** A tiny message relay shared by everyone in the test, in place of the public ones. */
type Ev = { id: string; kind: number; created_at: number; tags: string[][]; pubkey: string };
class Relay {
  /** Live messages get lost on the way; only what relays store arrives. */
  deaf = false;
  stored: Ev[] = []; subs = new Map<WebSocketRoute, Map<string, Record<string, unknown>[]>>();
  match(e: Ev, f: Record<string, unknown>) {
    return (!f.kinds || (f.kinds as number[]).includes(e.kind)) && (!f.since || e.created_at >= (f.since as number))
      && Object.entries(f).every(([k, v]) => k[0] !== "#" || e.tags.some((t) => t[0] === k[1] && (v as string[]).includes(t[1])));
  }
  attach(ws: WebSocketRoute) {
    const mine = new Map<string, Record<string, unknown>[]>(); this.subs.set(ws, mine);
    ws.onClose(() => { this.subs.delete(ws); });
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m[0] === "REQ") {
        mine.set(m[1], m.slice(2));
        for (const e of this.stored) if (m.slice(2).some((f: Record<string, unknown>) => this.match(e, f))) ws.send(JSON.stringify(["EVENT", m[1], e]));
        ws.send(JSON.stringify(["EOSE", m[1]]));
      } else if (m[0] === "CLOSE") mine.delete(m[1]);
      else if (m[0] === "EVENT") {
        const e = m[1] as Ev;
        // As the public relays do with live messages.
        if (e.kind >= 20000 && e.kind < 30000 && e.created_at < Date.now() / 1000 - 60) { ws.send(JSON.stringify(["OK", e.id, false, "invalid: ephemeral event expired"])); return; }
        if (e.kind < 20000 || e.kind >= 30000) this.stored.push(e);
        ws.send(JSON.stringify(["OK", e.id, true, ""]));
        if (this.deaf && e.kind >= 20000 && e.kind < 30000) return;
        for (const [other, subs] of this.subs) for (const [id, fs] of subs) if (fs.some((f) => this.match(e, f))) other.send(JSON.stringify(["EVENT", id, e]));
      }
    });
  }
}

const group = { i: "g-room-test", n: "קבוצת בדיקה", c: "c".repeat(64), k: Buffer.alloc(32, 7).toString("base64") };
const linkOf = (g: object) => `#join=${encodeURIComponent(Buffer.from(JSON.stringify(g)).toString("base64"))}`;
const join = `./${linkOf(group)}`;

async function person(browser: Browser, relay: Relay, opts: { phone?: boolean; blocked?: boolean; clock?: number }) {
  const ctx = await browser.newContext({ viewport: opts.phone ? { width: 375, height: 760 } : { width: 1280, height: 900 }, serviceWorkers: "block", locale: "he-IL" });
  await ctx.routeWebSocket(/^wss?:/, (ws) => relay.attach(ws));
  await ctx.addInitScript((o) => {
    localStorage.setItem("havruta.lang", "he"); sessionStorage.setItem("havruta.tour.seen", "1");
    if (o.clock) { const now = Date.now.bind(Date); Date.now = () => now() + o.clock!; }
    if (o.blocked) { // a network with no route between the two devices
      const set = RTCPeerConnection.prototype.setRemoteDescription;
      RTCPeerConnection.prototype.setRemoteDescription = function (d: RTCSessionDescriptionInit) { return set.call(this, { type: d.type, sdp: d.sdp?.replace(/a=candidate.*\r\n/g, "") }); } as typeof set;
      RTCPeerConnection.prototype.addIceCandidate = async () => {};
    }
    const cam = async () => { const c = document.createElement("canvas"); c.width = 320; c.height = 180; const g = c.getContext("2d")!; setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 80% 50%)`; g.fillRect(0, 0, 320, 180); }, 50); return c.captureStream(15); };
    navigator.mediaDevices.getUserMedia = cam; navigator.mediaDevices.getDisplayMedia = cam;
  }, opts);
  const page = await ctx.newPage(), errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(join);
  const pins = page.locator('input[type="password"]'), begin = page.getByRole("button", { name: /חברו את ה/ }).first();
  await expect(pins.first().or(begin)).toBeVisible();
  if (!(await pins.first().isVisible())) await begin.click();
  await pins.first().fill("abc");
  await expect(page.getByText("לפחות 6 תווים")).toBeVisible();
  await expect(page.getByText(/lock\.strength/)).toHaveCount(0);
  await pins.first().fill("test-pin-1"); await pins.nth(1).fill("test-pin-1"); await pins.nth(1).press("Enter");
  await expect(pins).toHaveCount(0);
  await page.getByRole("main").getByRole("button", { name: /הצטרפות ל/ }).click();
  await expect(page.getByText("הצטרפות לקבוצת לימוד")).toHaveCount(0);
  await expect(async () => {
    await page.evaluate((id) => { location.hash = `#/groups/${id}?tab=room`; }, group.i);
    await expect(page.getByRole("main").getByRole("button", { name: "כניסה לחדר" })).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  return { ctx, page, errors };
}
const enter = async (page: Page) => { await page.getByRole("main").getByRole("button", { name: "כניסה לחדר" }).click({ timeout: 8000 }); await expect(page.getByRole("timer").first()).toBeVisible(); };
const tab = async (page: Page, t: "board" | "room") => {
  const out = page.getByRole("button", { name: "יציאה ממסך מלא" }); // on a phone the board fills the screen
  if (await out.isVisible()) await out.click();
  await page.getByRole("main").getByRole("tab", { name: t === "board" ? "לוח משותף" : "חדר חי" }).click();
};
const notes = (page: Page) => page.getByRole("region", { name: "סיכום משותף" }).getByRole("textbox");
const chat = (page: Page) => page.getByRole("region", { name: "צ'אט" });
const say = async (page: Page, text: string) => { await chat(page).getByRole("textbox").fill(text); await chat(page).getByRole("button", { name: "שליחה" }).click(); await expect(chat(page).getByText(text)).toBeVisible(); };
const people = (page: Page) => page.getByRole("list", { name: /משתתפים|בחדר/ }).getByRole("listitem");
const inkIds = (page: Page) => page.evaluate(async (id) => {
  const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("havruta"); q.onsuccess = () => r(q.result); });
  const all = await new Promise<{ key: string; value: unknown }[]>((r) => { const q = db.transaction("kv").objectStore("kv").getAll(); q.onsuccess = () => r(q.result); });
  db.close();
  const row = all.find((x) => x.key.includes("board") && x.key.includes(id));
  return ((row?.value as { els?: { id: string }[] })?.els ?? []).map((e) => e.id).sort();
}, group.i);
const kv = (page: Page, prefix: string) => page.evaluate(async (p) => {
  const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("havruta"); q.onsuccess = () => r(q.result); });
  const all = await new Promise<{ key: string; value: unknown }[]>((r) => { const q = db.transaction("kv").objectStore("kv").getAll(); q.onsuccess = () => r(q.result); });
  db.close();
  return all.find((x) => x.key.startsWith(p))?.value;
}, prefix);
/** One line on the board, and it is really there on this device. */
async function draw(page: Page) {
  const before = (await inkIds(page)).length, c = page.locator("[data-board] canvas").first();
  await expect(c).toBeVisible();
  let b = await c.boundingBox(); // the board settles into its size first
  await expect(async () => { const now = await c.boundingBox(), was = b; b = now; expect(now).not.toBeNull(); expect(now).toEqual(was); }).toPass({ timeout: 5000, intervals: [250] });
  const x = b!.x + b!.width / 2, y = b!.y + b!.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 40, y + 30, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => (await inkIds(page)).length, { timeout: 5000 }).toBe(before + 1);
}
const close = (...c: BrowserContext[]) => Promise.all(c.map((x) => x.close()));

for (const blocked of [false, true]) {
  test(`phone and computer in one room: people, timer and board, ${blocked ? "without a direct connection" : "connected directly"}`, async ({ browser }) => {
    test.setTimeout(50_000);
    const relay = new Relay();
    // The phone's clock is three minutes off: it must not make the others invisible.
    const [phone, pc] = await Promise.all([person(browser, relay, { phone: true, blocked, clock: -180_000 }), person(browser, relay, { blocked })]);
    await enter(phone.page);
    await tab(phone.page, "board"); await draw(phone.page);
    await tab(phone.page, "room");
    await notes(phone.page).fill("נכתב לפני שנכנסו"); await say(phone.page, "מי מגיע?");
    await enter(pc.page);
    for (const x of [phone, pc]) {
      await expect(people(x.page)).toHaveCount(2, { timeout: 15_000 });
      await expect(people(x.page).and(x.page.getByTitle(blocked ? "מחובר, בלי קול ווידאו" : "מחובר", { exact: true }))).toBeVisible({ timeout: 20_000 });
      await expect(x.page.locator("[data-room-relay]")).toHaveCount(blocked ? 1 : 0);
    }
    // Notes and chat: what was there before, and what each side writes now.
    await expect(notes(pc.page)).toHaveValue("נכתב לפני שנכנסו", { timeout: 10_000 });
    await expect(chat(pc.page).getByText("מי מגיע?")).toBeVisible({ timeout: 10_000 });
    await say(pc.page, "אני כאן"); await expect(chat(phone.page).getByText("אני כאן")).toBeVisible({ timeout: 6000 });
    await say(phone.page, "מתחילים"); await expect(chat(pc.page).getByText("מתחילים")).toBeVisible({ timeout: 6000 });
    await notes(pc.page).fill("נכתב לפני שנכנסו\nמהמחשב"); await expect(notes(phone.page)).toHaveValue("נכתב לפני שנכנסו\nמהמחשב", { timeout: 6000 });
    await notes(phone.page).fill("נכתב לפני שנכנסו\nמהמחשב\nמהטלפון"); await expect(notes(pc.page)).toHaveValue("נכתב לפני שנכנסו\nמהמחשב\nמהטלפון", { timeout: 6000 });
    await pc.page.getByRole("region", { name: "טיימר פומודורו" }).getByRole("button", { name: "התחלה", exact: true }).click();
    await expect(phone.page.getByRole("region", { name: "טיימר פומודורו" }).getByRole("button", { name: "עצירה" }).first()).toBeVisible({ timeout: 6000 });
    // What the phone drew before the computer came, and what the computer draws now.
    await expect.poll(async () => (await inkIds(pc.page)).length, { timeout: 10_000 }).toBe(1);
    await tab(pc.page, "board"); await draw(pc.page);
    await expect.poll(async () => (await inkIds(phone.page)).length, { timeout: 10_000 }).toBe(2);
    if (!blocked) {
      await tab(pc.page, "room");
      await pc.page.getByRole("button", { name: "הפעלת מצלמה" }).click();
      const video = phone.page.locator("video");
      await expect(video).toHaveCount(1, { timeout: 15_000 });
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);
    }
    expect([...phone.errors, ...pc.errors]).toEqual([]);
    if (process.env.ROOM_SHOTS) { await phone.page.screenshot({ path: `${process.env.ROOM_SHOTS}/room-phone-${blocked}.png` }); await pc.page.screenshot({ path: `${process.env.ROOM_SHOTS}/room-pc-${blocked}.png` }); }
    expect(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await close(phone.ctx, pc.ctx);
  });
}

test("notes and chat arrive when live messages are lost, and wait for whoever comes after everyone left", async ({ browser }) => {
  test.setTimeout(50_000);
  const relay = new Relay(); relay.deaf = true;
  const [phone, pc] = await Promise.all([person(browser, relay, { phone: true }), person(browser, relay, {})]);
  await Promise.all([enter(phone.page), enter(pc.page)]);
  await notes(phone.page).fill("מהטלפון"); await say(phone.page, "שומעים?");
  await expect(notes(pc.page)).toHaveValue("מהטלפון", { timeout: 12_000 });
  await expect(chat(pc.page).getByText("שומעים?")).toBeVisible({ timeout: 12_000 });
  await say(pc.page, "הכול ברור"); await expect(chat(phone.page).getByText("הכול ברור")).toBeVisible({ timeout: 12_000 });
  await say(pc.page, "ביי");
  await tab(phone.page, "board"); await draw(phone.page);
  await expect.poll(async () => (await inkIds(pc.page)).length, { timeout: 15_000 }).toBe(1);
  await tab(phone.page, "room");
  for (const x of [phone, pc]) await x.page.getByRole("main").getByRole("button", { name: /^יציאה/ }).first().click();
  await expect.poll(() => relay.stored.filter((e) => e.tags.some((t) => t[0] === "k" && t[1] === "talk")).length).toBeGreaterThan(2);
  await pc.page.waitForTimeout(500);
  await close(phone.ctx, pc.ctx);
  const late = await person(browser, relay, {});
  await enter(late.page);
  await expect(notes(late.page)).toHaveValue("מהטלפון", { timeout: 10_000 });
  for (const x of ["שומעים?", "ביי"]) await expect(chat(late.page).getByText(x)).toBeVisible();
  expect([...phone.errors, ...pc.errors, ...late.errors]).toEqual([]);
  await close(late.ctx);
});

test("a new group key while the room is open: whoever was in it and whoever comes with the new link meet", async ({ browser }) => {
  test.setTimeout(50_000);
  const relay = new Relay(), renewed = linkOf({ ...group, k: Buffer.alloc(32, 9).toString("base64"), t: Math.floor(Date.now() / 1000) - 5 });
  const [phone, pc] = await Promise.all([person(browser, relay, { phone: true }), person(browser, relay, {})]);
  const renew = async (page: Page) => {
    await page.evaluate((h) => { location.hash = h; }, renewed);
    await page.getByRole("main").getByRole("button", { name: /הצטרפות ל/ }).click();
    await expect(page.getByText("הצטרפות לקבוצת לימוד")).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.evaluate((id) => { location.hash = `#/groups/${id}?tab=room`; }, group.i);
  };
  await enter(phone.page);
  await Promise.all([renew(phone.page), renew(pc.page)]);
  await enter(pc.page);
  for (const x of [phone, pc]) await expect(people(x.page)).toHaveCount(2, { timeout: 15_000 });
  await say(phone.page, "רואים אותי?");
  await expect(chat(pc.page).getByText("רואים אותי?")).toBeVisible({ timeout: 8000 });
  expect([...phone.errors, ...pc.errors]).toEqual([]);
  await close(phone.ctx, pc.ctx);
});

test("whoever came by link straight to the room is in the member list, can be taken out, and can come back", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = new Relay();
  const [phone, pc] = await Promise.all([person(browser, relay, { phone: true }), person(browser, relay, {})]);
  // The computer is the one that opened the group (its own key as the owner).
  let owner = "";
  await expect.poll(async () => {
    const dev = await kv(pc.page, "gtalk.device") as string, known = (await kv(pc.page, "group.members.") ?? {}) as Record<string, { devs?: string[] }>;
    return owner = Object.keys(known).find((pk) => known[pk].devs?.includes(dev)) ?? "";
  }).toBeTruthy();
  await Promise.all([phone, pc].map(async ({ page }) => {
    await page.evaluate((h) => { location.hash = h; }, linkOf({ ...group, o: owner }));
    await page.getByRole("main").getByRole("button", { name: /הצטרפות ל/ }).click();
    await page.waitForTimeout(300);
    await page.evaluate((id) => { location.hash = `#/groups/${id}?tab=room`; }, group.i);
  }));
  await Promise.all([enter(phone.page), enter(pc.page)]);
  await expect(people(pc.page)).toHaveCount(2, { timeout: 15_000 });
  const settings = async () => { await pc.page.getByRole("main").getByRole("button", { name: "עוד", exact: true }).first().click(); await pc.page.getByRole("menuitem", { name: "הגדרות הקבוצה" }).click(); };
  await settings();
  const list = pc.page.locator("[data-group-members]");
  await expect(list.getByRole("listitem")).toHaveCount(2, { timeout: 8000 });
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  if (process.env.ROOM_SHOTS) await pc.page.screenshot({ path: `${process.env.ROOM_SHOTS}/members.png` });
  await list.getByRole("checkbox").check();
  pc.page.once("dialog", (d) => void d.accept());
  await list.getByRole("button", { name: "להוציא חבר אחד" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await pc.page.keyboard.press("Escape");
  await expect(people(pc.page)).toHaveCount(1, { timeout: 15_000 });
  await expect(phone.page.getByText("הקבוצה עברה למפתח חדש")).toBeVisible({ timeout: 10_000 });
  await expect(people(phone.page)).toHaveCount(1, { timeout: 35_000 });
  // A new invitation brings the phone back, to the room and to the list.
  const now = await pc.page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("havruta"); q.onsuccess = () => r(q.result); });
    const g = await new Promise<{ key: string; keyAt: number; owner: string }>((r) => { const q = db.transaction("groups").objectStore("groups").get(id); q.onsuccess = () => r(q.result); }); db.close(); return g;
  }, group.i);
  await phone.page.evaluate((h) => { location.hash = h; }, linkOf({ ...group, k: now.key, t: now.keyAt, o: now.owner }));
  await phone.page.getByRole("main").getByRole("button", { name: /הצטרפות ל/ }).click();
  await phone.page.waitForTimeout(300);
  await phone.page.evaluate((id) => { location.hash = `#/groups/${id}?tab=room`; }, group.i);
  for (const x of [phone, pc]) await expect(people(x.page)).toHaveCount(2, { timeout: 15_000 });
  await settings();
  await expect(list.getByRole("listitem")).toHaveCount(2, { timeout: 8000 });
  expect([...phone.errors, ...pc.errors]).toEqual([]);
  await close(phone.ctx, pc.ctx);
});

for (const blocked of [false, true]) test(`pages, a tree, a formula and a PDF on the board reach the other person ${blocked ? "without a direct connection" : ""}`, async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = new Relay();
  const [phone, pc] = await Promise.all([person(browser, relay, { phone: true, blocked }), person(browser, relay, { blocked })]);
  // Straight to the board on both: no button in between.
  await tab(phone.page, "board"); await tab(pc.page, "board");
  const label = (page: Page) => page.locator("[data-board] canvas").first(), B = pc.page.locator("[data-board]");
  await expect(label(phone.page)).toBeVisible(); await expect(label(pc.page)).toBeVisible();
  await B.getByRole("button", { name: "עמוד חדש" }).click();
  await B.getByRole("button", { name: "צורות" }).click(); await pc.page.getByRole("menuitem", { name: "עץ" }).click();
  await B.getByRole("button", { name: "צורות" }).click(); await pc.page.getByRole("menuitem", { name: "נוסחה" }).click();
  await pc.page.locator("[data-board-math] textarea").fill("\\frac{a}{b}"); await pc.page.keyboard.press("Enter");
  await expect(label(pc.page)).toHaveAttribute("aria-label", "לוח משותף, 14 פריטים");
  await pc.page.locator('[data-board] input[type="file"]').setInputFiles({ name: "exam.pdf", mimeType: "application/pdf", buffer: pdf(2) });
  await expect(label(pc.page)).toHaveAttribute("aria-label", "לוח משותף, 2 פריטים", { timeout: 15_000 });
  // The phone sees that there are more pages, and what is on them.
  const next = phone.page.locator("[data-board]").getByRole("button", { name: "העמוד הבא" });
  await next.click({ timeout: 20_000 });
  await expect(label(phone.page)).toHaveAttribute("aria-label", "לוח משותף, 14 פריטים", { timeout: 15_000 });
  // Real exam pages are too big for the message relays, so without a direct connection nothing is promised here.
  if (!blocked) { await next.click({ timeout: 15_000 }); await expect(label(phone.page)).toHaveAttribute("aria-label", "לוח משותף, 2 פריטים", { timeout: 15_000 }); }
  expect([...phone.errors, ...pc.errors]).toEqual([]);
  await close(phone.ctx, pc.ctx);
});

test("leaving, refreshing and coming in again: still one person for everyone, at once", async ({ browser }) => {
  test.setTimeout(50_000);
  const relay = new Relay();
  const [phone, pc] = await Promise.all([person(browser, relay, { phone: true }), person(browser, relay, {})]);
  await enter(phone.page); await enter(pc.page);
  await expect(people(phone.page)).toHaveCount(2, { timeout: 10_000 });
  // The most entries the phone ever saw together, checked all the time.
  await phone.page.evaluate(() => { const w = window as unknown as { most: number }; w.most = 0; const list = [...document.querySelectorAll("ul")].find((u) => /משתתפים|בחדר/.test(u.getAttribute("aria-label") ?? ""))!; new MutationObserver(() => { w.most = Math.max(w.most, list.children.length); }).observe(list, { childList: true }); });
  await pc.page.getByRole("button", { name: /יציאה מהחדר/ }).first().click();
  await expect(people(phone.page)).toHaveCount(1, { timeout: 4000 });
  await enter(pc.page);
  await expect(people(phone.page)).toHaveCount(2, { timeout: 6000 });
  for (let i = 0; i < 2; i++) {
    await pc.page.reload();
    await pc.page.locator('input[type="password"]').first().fill("test-pin-1"); await pc.page.keyboard.press("Enter");
    await enter(pc.page);
    await expect(people(pc.page)).toHaveCount(2, { timeout: 8000 });
    await expect(people(phone.page)).toHaveCount(2);
  }
  expect(await phone.page.evaluate(() => (window as unknown as { most: number }).most)).toBeLessThanOrEqual(2);
  await close(phone.ctx, pc.ctx);
});
