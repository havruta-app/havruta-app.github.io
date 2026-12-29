/** One student, several devices: everything syncs through a Dropbox and a relay that this test plays itself (syncBench.ts). */
import { demoTable, enterDemo, expect, expectNoOverflow, go, pdf, settle, test } from "./fixtures";
import { all, another, Bench, first, PIN, put, toFold, toSettings, unlock } from "./syncBench";

const M = "/sync/v2/manifest.json", phone = { viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true };
type Dev = { name: string; officeMode: boolean; revokedAt?: number; leftAt?: number };
type N = { id: string; title: string; body: string; deleted?: boolean; conflictOf?: string; versions: { body: string }[] };
const devs = (b: Bench) => Object.values(b.json<{ devices: Record<string, Dev> }>(M).devices), named = (b: Bench, n: string) => devs(b).find((d) => d.name === n);
const note = (id: string, body: string) => ({ id, courseId: "general", title: "סיכום", body, tags: [], versions: [], createdAt: 1, updatedAt: Date.now() });

test("my devices: a name, office mode, removing one from afar, and leaving a computer", async ({ browser }) => {
  test.setTimeout(150_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B", phone);
  await first(A.page); await another(B.page, "הטלפון שלי"); await expectNoOverflow(B.page, "home on a phone"); expect(b.files.size).toBeGreaterThan(1);
  for (const [, f] of b.files) expect(f.bytes.toString("utf8")).not.toContain(PIN);
  // Both are on the list, on both, and a name given on one reaches the other.
  await toSettings(A.page); const row = A.page.locator('[data-device="other"]'); await expect(A.page.locator("[data-this-device]")).toHaveText("מכשיר זה"); await expect(row.getByLabel("שם המכשיר")).toHaveValue("הטלפון שלי", { timeout: 20_000 });
  await row.getByLabel("שם המכשיר").fill("הטלפון הישן"); await row.getByLabel("שם המכשיר").blur(); await expect.poll(() => !!named(b, "הטלפון הישן")).toBe(true);
  await toSettings(B.page); await expectNoOverflow(B.page, "my devices at 360"); await B.page.getByRole("button", { name: "סנכרון עכשיו" }).first().click(); await expect(B.page.locator('[data-device="this"]').getByLabel("שם המכשיר")).toHaveValue("הטלפון הישן", { timeout: 20_000 });
  // Office mode: the badge, the minutes, and in the header a lock and a way out.
  await A.page.locator("[data-office]").click(); await expect(A.page.locator('[data-device="this"] [data-office-badge]')).toBeVisible(); await expect(A.page.getByLabel("נעילה אחרי")).toHaveValue("10"); await expect(A.page.locator("[data-office-mark]:visible").first()).toBeVisible();
  await expect.poll(() => devs(b).filter((d) => d.officeMode).length).toBe(1);
  await A.page.locator("[data-sync-pill]:visible").first().click(); const panel = A.page.locator("[data-sync-panel]"); await expect(panel.getByRole("button", { name: "נתק ונקה מכשיר" })).toBeVisible(); await panel.getByRole("button", { name: "נעל עכשיו" }).click(); await unlock(A.page);
  // A second tab, open and unlocked, locks with the first.
  const tab = await A.context.newPage(); await tab.goto("./#/calendar"); await unlock(tab); await A.page.bringToFront(); await A.page.locator("[data-sync-pill]:visible").first().click(); await A.page.locator("[data-sync-panel]").getByRole("button", { name: "נעל עכשיו" }).click();
  await expect(tab.locator('input[autocomplete="current-password"]')).toBeVisible(); await unlock(tab); await unlock(A.page);
  // Removed from afar: it is told at once, empties itself, says why, and nothing of it reaches the cloud any more.
  await toSettings(A.page); A.page.once("dialog", (d) => void d.accept()); const from = b.writes.length; await A.page.locator('[data-device="other"]').getByRole("button", { name: "הסר מרחוק" }).click();
  await expect(B.page.locator("[data-removed-notice]")).toBeVisible({ timeout: 25_000 }); await expect(B.page.getByRole("dialog")).toContainText("המכשיר הוסר מרחוק ממכשיר אחר"); await expectNoOverflow(B.page, "the notice at 360");
  expect(b.writes.slice(from).filter((w) => w.by === "B")).toEqual([]); expect(await B.page.evaluate(async () => { const l = await indexedDB.databases(); return [l.length <= 1, localStorage.getItem("havruta.account")]; })).toEqual([true, null]); expect((await all(B.page, "kv")).length).toBeLessThan(3);
  await B.page.getByRole("button", { name: "הבנתי" }).click(); await expect(B.page.locator("[data-removed-notice]")).toHaveCount(0); await B.page.reload(); await settle(B.page); await expect(B.page.locator("[data-removed-notice]")).toHaveCount(0);
  await expect(A.page.locator('[data-device="other"] [data-state="revoked"]')).toBeVisible(); await expect(A.page.locator("[data-removed]").getByRole("button", { name: /החלף PIN לכספת/ })).toBeVisible();
  // Leaving this computer: what waits goes first; when it can't, nothing is deleted.
  await put(A.page, "notes", [note("late1", "נכתב רגע לפני היציאה")]); await toFold(A.page, "data"); b.offline.add("A"); await A.page.getByRole("button", { name: "נתק ומחק הכול מהמחשב הזה" }).click(); const leave = A.page.locator("[data-leave-dialog]"); await expect(leave.getByRole("checkbox")).toBeChecked();
  await leave.getByRole("button", { name: "נתק ומחק" }).click(); await expect(leave).toContainText("לא נמחק כלום", { timeout: 40_000 }); expect((await all<N>(A.page, "notes")).length).toBe(1); b.offline.delete("A");
  await leave.getByRole("button", { name: "נתק ומחק" }).click(); await expect(A.page.getByRole("button", { name: /חברו את ה/ }).first()).toBeVisible({ timeout: 40_000 });
  await expect(tab.getByRole("button", { name: /חברו את ה/ }).first()).toBeVisible({ timeout: 20_000 }); // and it is empty in the other tab too
  expect(b.files.has("/sync/v2/shards/notes/late1.enc")).toBe(true); expect(devs(b).filter((d) => d.leftAt)).toHaveLength(1); expect(await A.page.evaluate(() => localStorage.getItem("havruta.account"))).toBeNull(); expect((await all(A.page, "notes")).length).toBe(0);
  expect([...A.errors, ...B.errors]).toEqual([]); await A.context.close(); await B.context.close();
});

test("a lost device: with no cloud it locks and deletes nothing, then the cloud says so; a new code, the old backup gone, a new recovery key", async ({ browser }) => {
  test.setTimeout(150_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B"); await first(A.page); await another(B.page, "הלפטופ האבוד"); const old = ["/havruta-backup.json", "/havruta-vault.json"];
  await toSettings(A.page); await expect(A.page.locator('[data-device="other"]')).toBeVisible({ timeout: 20_000 }); await A.page.waitForTimeout(500);
  // It hears, but can't ask the cloud: locked, everything still there, and nothing sent.
  await put(B.page, "notes", [note("n1", "עוד כאן")]); b.noCloud.add("B"); const from = b.writes.length;
  A.page.once("dialog", (d) => void d.accept()); await A.page.locator('[data-device="other"]').getByRole("button", { name: "הסר מרחוק" }).click();
  await expect(B.page.locator('input[autocomplete="current-password"]')).toBeVisible({ timeout: 25_000 }); expect((await all(B.page, "notes")).length).toBe(1); await unlock(B.page);
  await B.page.locator("[data-sync-pill]:visible").first().click(); await expect(B.page.locator("[data-sync-panel]")).toContainText("שום דבר לא נמחק"); expect((await all(B.page, "notes")).length).toBe(1);
  b.noCloud.delete("B"); /* it asks again by itself, or with the button */ await B.page.locator("[data-sync-panel]").getByRole("button", { name: "סנכרון עכשיו" }).click({ timeout: 3000 }).catch(() => {}); await expect(B.page.locator("[data-removed-notice]")).toBeVisible({ timeout: 25_000 }); expect(b.writes.slice(from).filter((w) => w.by === "B")).toEqual([]);
  // The new code, at the width of a phone.
  await A.page.setViewportSize({ width: 360, height: 760 });
  for (const f of old) b.files.set(f, { bytes: Buffer.from("{}"), rev: "old" });
  const box = A.page.locator("[data-removed]"); await box.getByRole("button", { name: /החלף PIN לכספת/ }).click(); await expect(box.locator("[data-drop-old]")).toBeChecked(); await expectNoOverflow(A.page, "the new code at 360");
  for (const i of [0, 1]) await box.locator('input[type="password"]').nth(i).fill("newcode7"); await box.getByRole("button", { name: "החלפת הקוד" }).click();
  await expect(box).toContainText("הגיבוי הישן נמחק מהענן", { timeout: 40_000 }); for (const f of old) expect(b.files.has(f)).toBe(false); expect(b.json<{ keyEpoch: number }>(M).keyEpoch).toBe(2);
  await expect(box).toContainText("המפתח הישן כבר לא עובד"); await expect(box.locator("[data-recovery-code]")).toContainText(/[A-Z0-9]{5}-/); await expectNoOverflow(A.page, "the recovery key at 360"); await expect(box.getByRole("button", { name: "סגירה" })).toHaveCount(0);
  await box.getByLabel("שמרתי את המפתח במקום בטוח").check(); await box.getByRole("button", { name: "סגירה" }).click(); await expect(box).toHaveCount(0);
  // From the settings, with nothing lost: offered, not ticked.
  await toFold(A.page, "recovery"); await A.page.getByRole("button", { name: "החלף PIN לכספת" }).click(); await expect(A.page.locator("[data-drop-old]")).not.toBeChecked();
  expect([...A.errors, ...B.errors]).toEqual([]); await A.context.close(); await B.context.close();
});

test("a note written on two devices at once: both stay, compared and merged, also on a phone", async ({ browser }) => {
  test.setTimeout(150_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B", phone);
  await first(A.page); await put(A.page, "notes", [note("n1", "פתיחה\n\nמשותף\n\nסוף")]);
  await A.page.reload(); await unlock(A.page); await expect.poll(() => b.files.has("/sync/v2/shards/notes/n1.enc"), { timeout: 30_000 }).toBe(true);
  await another(B.page, "טלפון"); await expect.poll(async () => (await all<N>(B.page, "notes")).length, { timeout: 20_000 }).toBe(1);
  // Apart from each other, each changes the same note.
  b.offline.add("B"); const [n] = await all<N>(B.page, "notes"); await put(B.page, "notes", [{ ...n, body: "פתיחה מהטלפון\n\nמשותף\n\nסוף", updatedAt: Date.now() }]);
  await put(A.page, "notes", [{ ...n, body: "פתיחה\n\nמשותף\n\nסוף\nשורה מהמחשב", updatedAt: Date.now() }]); const sync = async (p: typeof A.page) => { await p.locator("[data-sync-pill]:visible").first().click(); await p.locator("[data-sync-panel]").getByRole("button", { name: "סנכרון עכשיו" }).click(); await settle(p, 600); if (await p.locator("[data-sync-panel]").count()) await p.keyboard.press("Escape"); };
  await sync(A.page); b.offline.delete("B"); await sync(B.page); await expect.poll(async () => (await all<N>(B.page, "notes")).filter((x) => x.conflictOf).length, { timeout: 20_000 }).toBe(1);
  expect((await all<N>(B.page, "notes")).map((x) => x.body).sort()).toEqual(["פתיחה\n\nמשותף\n\nסוף\nשורה מהמחשב", "פתיחה מהטלפון\n\nמשותף\n\nסוף"].sort());
  await sync(A.page); await go(A.page, "#/notebooks/general/n1"); await expect(A.page.locator("[data-conflict-bar]")).toBeVisible({ timeout: 20_000 }); await A.page.getByRole("button", { name: "השוואה ומיזוג" }).click(); await expect(A.page.locator("[data-note-conflict] [data-changed]")).toHaveCount(2);
  const [l, r] = [await A.page.locator('[data-side="mine"]').first().boundingBox(), await A.page.locator('[data-side="theirs"]').first().boundingBox()]; expect(l!.y).toBe(r!.y); await expect(A.page.locator("[data-note-conflict]")).toContainText("הגרסה במכשיר הזה"); await A.page.keyboard.press("Escape");
  // On the phone: one above the other, opens by itself when asked to, and what is ticked is what stays.
  await toSettings(B.page); await B.page.locator("[data-clash-pref]").selectOption("auto_open_compare"); await go(B.page, "#/notebooks/general/n1"); const box = B.page.locator("[data-note-conflict]"); await expect(box).toBeVisible({ timeout: 20_000 }); await expectNoOverflow(B.page, "comparing at 360");
  const [p, q] = [await box.locator('[data-side="mine"]').first().boundingBox(), await box.locator('[data-side="theirs"]').first().boundingBox()]; expect(q!.y).toBeGreaterThan(p!.y + p!.height - 1); expect(await box.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await box.getByRole("button", { name: "מזג לפי פסקאות" }).click(); await box.locator("[data-changed]").first().getByRole("checkbox").filter({ hasNot: B.page.locator("x") }).last().click(); await box.getByRole("button", { name: "מיזוג לפתק אחד" }).click(); await expect(box).toHaveCount(0);
  const done = (await all<N>(B.page, "notes")).find((x) => x.id === "n1")!; expect(done.body).toContain("שורה מהמחשב"); expect(done.body.match(/פתיחה/g)).toHaveLength(1); expect(done.versions.length).toBeGreaterThanOrEqual(2); await expect(B.page.locator("[data-conflict-bar]")).toHaveCount(0);
  await expect.poll(async () => (await all<N>(A.page, "notes")).find((x) => x.id === "n1")?.body, { timeout: 30_000 }).toBe(done.body); await expect(A.page.locator("[data-conflict-bar]")).toHaveCount(0);
  expect([...A.errors, ...B.errors]).toEqual([]); await A.context.close(); await B.context.close();
});

test("one focus timer, one page of a PDF, and continue where you left off", async ({ browser }) => {
  test.setTimeout(150_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B", phone);
  await first(A.page); await put(A.page, "courses", [{ id: "local:c1", accountId: "local", moodleId: 0, shortname: "אלגברה", fullname: "אלגברה", courseHash: "h1", updatedAt: Date.now() }]); await A.page.reload(); await unlock(A.page); await expect.poll(() => b.files.has("/sync/v2/shards/courses.enc"), { timeout: 30_000 }).toBe(true);
  await another(B.page, "טלפון"); type Run = { phase: string; endsAt: number | null } | null; const run = (p: typeof A.page): Promise<Run> => p.evaluate(() => JSON.parse(localStorage.getItem("havruta.focus.run") ?? "null") as never);
  await go(A.page, "#/focus"); await A.page.locator("#main").getByRole("button", { name: /התחל/ }).first().click(); await expect.poll(async () => (await run(B.page))?.endsAt ?? 0, { timeout: 15_000 }).toBeGreaterThan(0); expect((await run(B.page))!.endsAt).toBe((await run(A.page))!.endsAt);
  await go(B.page, "#/focus"); await B.page.locator("#main").getByRole("button", { name: /השהי|הפסק/ }).first().click(); await expect.poll(async () => (await run(A.page))?.endsAt, { timeout: 15_000 }).toBe((await run(B.page))?.endsAt ?? null);
  // The PDF: the file itself comes only when it is opened, on the page the other device was on.
  await go(A.page, "#/notebooks/general"); await put(A.page, "kv", [{ key: "settings.syncFiles", value: true, updatedAt: Date.now() }]);
  await A.page.evaluate(async (l) => { const blob = new Blob([new Uint8Array(l)], { type: "application/pdf" }), db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("havruta"); q.onsuccess = () => ok(q.result); }); await new Promise<void>((ok) => { const x = db.transaction("myFiles", "readwrite"); x.objectStore("myFiles").put({ id: "pdf-test-1", courseId: "general", name: "הרצאה 1.pdf", mime: "application/pdf", size: blob.size, kind: "pdf", blob, source: "import", addedAt: Date.now() }); x.oncomplete = () => ok(); }); db.close(); }, [...pdf(6)]);
  await go(A.page, "#/pdf/f/pdf-test-1"); const pages = A.page.getByTestId("pdf-studio").locator("[data-page]"); await expect(pages.first()).toBeVisible({ timeout: 20_000 }); await settle(A.page, 600); const at = (await pages.first().boundingBox())!; await A.page.mouse.move(at.x + at.width / 2, 400); for (let i = 0; i < 4; i++) { await A.page.mouse.wheel(0, 700); await A.page.waitForTimeout(150); }
  await expect.poll(async () => ((await all<{ key: string; value: { v: { page: number } } }>(A.page, "syncMeta")).find((x) => x.key === "live:pdf:pdf-test-1")?.value.v.page ?? 0), { timeout: 15_000 }).toBeGreaterThan(0);
  // It was the last place, so the phone's home screen offers it.
  await go(B.page, "#/calendar"); await go(B.page, "#/"); await expect(B.page.locator("[data-resume]")).toContainText("הרצאה 1", { timeout: 30_000 }); await expectNoOverflow(B.page, "home with the way back"); await B.page.locator("[data-resume]").getByRole("button").click(); await expect(B.page.locator("[data-resume]")).toHaveCount(0);
  for (const p of [A.page, B.page]) { await put(p, "kv", [{ key: "settings.syncFiles", value: true, updatedAt: Date.now() }]); await go(p, "#/calendar"); await p.locator("[data-sync-pill]:visible").first().click(); await p.locator("[data-sync-panel]").getByRole("button", { name: "סנכרון עכשיו" }).click(); await p.keyboard.press("Escape"); if (p === A.page) await expect.poll(() => b.files.has("/sync/v2/shards/files.enc"), { timeout: 20_000 }).toBe(true); }
  await expect.poll(async () => (await all<{ d: string }>(B.page, "syncRows")).some((r) => r.d === "files"), { timeout: 20_000 }).toBe(true); // the list came, the file itself didn't
  expect((await all(B.page, "myFiles")).length).toBe(0); await go(B.page, "#/pdf/f/pdf-test-1"); await expect(B.page.getByTestId("pdf-studio").locator("[data-page]").first()).toBeVisible({ timeout: 30_000 }); await expect(B.page.getByText(/המשכת מעמוד \d+ \(מ-/)).toBeVisible({ timeout: 10_000 }); await expect(B.page.getByRole("button", { name: "חזור לעמוד 1" })).toBeVisible(); await expectNoOverflow(B.page, "the PDF at 360");
  // And the page itself is drawn, not an empty sheet: there is ink on the one in the middle of the screen.
  await expect.poll(() => B.page.evaluate(() => { const s = document.querySelector("[data-testid=ps-scroll]")!.getBoundingClientRect(), p = [...document.querySelectorAll<HTMLElement>("[data-testid=ps-scroll] [data-page]")].find((x) => { const r = x.getBoundingClientRect(); return r.top < s.top + 40 && r.bottom > s.top + 40; }), c = p?.querySelector("canvas"); if (!c?.width || p!.dataset.n === "1") return 0; const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 120) n++; return n; }), { timeout: 10_000 }).toBeGreaterThan(50);
  expect([...A.errors, ...B.errors]).toEqual([]); await A.context.close(); await B.context.close();
});

test("a page made on one device reaches the other by itself, and the list there fills in", async ({ browser }) => {
  test.setTimeout(120_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B", phone); await first(A.page); await another(B.page, "טאבלט");
  for (const p of [A.page, B.page]) await put(p, "kv", [{ key: "settings.syncFiles", value: true, updatedAt: Date.now() }]);
  await go(B.page, "#/notebooks/general"); await go(A.page, "#/notebooks/general"); await settle(A.page, 500);
  const add = (id: string, name: string, o: object) => A.page.evaluate(async ([l, id, name, o]) => { const blob = new Blob([new Uint8Array(l as number[])], { type: "application/pdf" }), db: IDBDatabase = await new Promise((ok) => { const q = indexedDB.open("havruta"); q.onsuccess = () => ok(q.result); }); await new Promise<void>((ok) => { const x = db.transaction(["myFiles", "syncOutbox"], "readwrite"); x.objectStore("myFiles").put({ id, courseId: "general", name, mime: "application/pdf", size: blob.size, kind: "pdf", blob, addedAt: Date.now(), ...(o as object) }); x.objectStore("syncOutbox").add({ domain: "files", dirtyAt: Date.now(), retryCount: 0 }); x.oncomplete = () => ok(); }); db.close(); }, [[...pdf(2)], id, name, o] as const);
  await add("page-e2e-1", "דף כתיבה.pdf", { source: "import" }); await A.page.evaluate(() => dispatchEvent(new Event("online")));
  await expect.poll(() => b.files.has("/sync/v2/shards/files.enc"), { timeout: 15_000 }).toBe(true); await expect(B.page.locator("#main").getByRole("button", { name: "דף כתיבה", exact: true })).toBeVisible({ timeout: 15_000 }); // nobody pressed anything on B, and it didn't reload
  expect((await all(B.page, "myFiles")).length).toBe(0); await B.page.locator("#main").getByRole("button", { name: "דף כתיבה", exact: true }).click(); await expect.poll(async () => (await all(B.page, "myFiles")).length, { timeout: 15_000 }).toBe(1);
  // Deleted on one: it leaves the other's list and storage too, and stays away.
  await expect(A.page.locator("#main").getByRole("button", { name: "דף כתיבה", exact: true })).toBeVisible(); await A.page.locator("#main").getByRole("button", { name: "דף כתיבה", exact: true }).click({ button: "right" }); A.page.once("dialog", (d) => void d.accept()); await A.page.getByRole("menuitem", { name: "מחיקה" }).click();
  await expect.poll(async () => (await all(B.page, "myFiles")).length, { timeout: 15_000 }).toBe(0); await go(B.page, "#/notebooks/general"); await settle(B.page, 1500); await expect(B.page.locator("#main").getByRole("button", { name: "דף כתיבה", exact: true })).toHaveCount(0); expect((await all(A.page, "myFiles")).length).toBe(0);
  expect([...A.errors, ...B.errors]).toEqual([]); await A.context.close(); await B.context.close();
});

// With the app's service worker, and without one: a private window that never stored the note's screen.
for (const sw of ["allow", "block"] as const) test(`removed while it has no network: opened with the code, a note can be written, or it says calmly why not (service worker: ${sw})`, async ({ browser }) => {
  test.setTimeout(100_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B", { serviceWorkers: sw }); await first(A.page); await another(B.page, "משרד"); await put(B.page, "notes", [note("n1", "עוד כאן")]);
  if (sw === "allow") await B.page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 });
  await toSettings(A.page); await expect(A.page.locator('[data-device="other"]')).toBeVisible({ timeout: 20_000 }); b.noCloud.add("B"); await B.context.setOffline(true);
  A.page.once("dialog", (d) => void d.accept()); await A.page.locator('[data-device="other"]').getByRole("button", { name: "הסר מרחוק" }).click(); await expect(B.page.locator('input[autocomplete="current-password"]')).toBeVisible({ timeout: 25_000 }); await unlock(B.page); await go(B.page, "#/notebooks/general/n1");
  if (sw === "allow") { const ed = B.page.locator("[data-editor] [contenteditable=true]").first(); await expect(ed).toBeVisible({ timeout: 15_000 }); const from = b.writes.length; await ed.click(); await B.page.keyboard.type("בלי רשת "); await expect.poll(async () => (await all<N>(B.page, "notes"))[0].body, { timeout: 8000 }).toContain("בלי רשת"); expect(b.writes.slice(from).filter((w) => w.by === "B")).toEqual([]); }
  else await expect(B.page.locator("[role=status][data-away]")).toBeVisible({ timeout: 15_000 });
  await expect(B.page.getByText("משהו השתבש")).toHaveCount(0); expect((await all<N>(B.page, "notes")).length).toBe(1); await A.context.close(); await B.context.close();
});

test("the code was replaced on another device: a short field for the new one, the recovery key behind a link, and it opens", async ({ browser }) => {
  test.setTimeout(100_000); const b = new Bench(), A = await b.device(browser, "A"), B = await b.device(browser, "B", phone); await first(A.page); await another(B.page, "טאבלט"); await toFold(A.page, "recovery");
  await A.page.getByRole("button", { name: "החלף PIN לכספת" }).click(); const box = A.page.locator("#set-recovery"); for (const i of [0, 1]) await box.locator('input[type="password"]').nth(i).fill("newcode7"); await box.getByRole("button", { name: "החלפת הקוד" }).click(); await expect(box.locator("[data-recovery-code]")).toBeVisible({ timeout: 40_000 });
  /* it hears by itself, soon after */ await expect(B.page.locator("[data-code-changed]")).toHaveText("קוד הכספת הוחלף במכשיר אחר. הזינו את הקוד החדש.", { timeout: 25_000 }); await expect(B.page.locator('form input:not([type=checkbox])')).toHaveCount(1); await expect(B.page.getByRole("button", { name: "שכחתם את הקוד? פתיחה עם מפתח שחזור" })).toBeVisible(); await expectNoOverflow(B.page, "the new code at 360");
  const f = B.page.locator('input[autocomplete="current-password"]'); await f.fill("wrong-one"); await f.press("Enter"); await expect(B.page.getByRole("alert").first()).toContainText("זה לא הקוד החדש"); await unlock(B.page, "newcode7"); await expect(B.page.locator('[data-sync-pill="synced"]:visible').first()).toBeVisible({ timeout: 20_000 });
  expect([...A.errors, ...B.errors]).toEqual([]); await A.context.close(); await B.context.close();
});

test("the demo has none of it: no pill, no devices, and nothing asked of a cloud or a relay about them", async ({ page, errors }) => {
  void errors; const b = new Bench(); await b.join(page.context(), "demo"); await enterDemo(page); await go(page, "#/settings#set-cloud"); await expect(page.locator("#set-cloud")).toBeVisible(); await expect(page.locator("[data-my-devices]")).toHaveCount(0); await expect(page.locator("[data-sync-pill]")).toHaveCount(0);
  await go(page, "#/focus"); await page.locator("#main").getByRole("button", { name: /התחל/ }).first().click(); await go(page, "#/notebooks/general"); await go(page, "#/"); await settle(page, 1500); await expect(page.locator("[data-resume]")).toHaveCount(0);
  expect(await demoTable(page, "syncMeta")).toEqual([]); expect(await demoTable(page, "syncOutbox")).toEqual([]); expect(await demoTable(page, "syncRows")).toEqual([]); expect(b.asked).toEqual([]); expect(b.files.size).toBe(0);
});
