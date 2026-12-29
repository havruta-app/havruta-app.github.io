/** Students' files open inside the grading screen: demo samples, and a Moodle that forbids framing. */
import { strToU8, zipSync } from "fflate";
import { demoTable, enterDemo, expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";
import { makePdf } from "../src/staff/demoFiles";

const openGrading = async (page: Page) => {
  const id = (await demoTable<{ id: string; role?: string }>(page, "courses")).find((c) => c.role === "staff")!.id;
  await go(page, `#/course/${encodeURIComponent(id)}?tab=staff&tool=grading`);
};
test.use({ actionTimeout: 10_000 });
const T = {
  he: { all: /^הכל/, lines: "קוד", rotate: "סיבוב ב-90 מעלות", next: "העמוד הבא", back: "חזרה לרשימת ההגשות" },
  en: { all: /^All/, lines: "Code", rotate: "Rotate 90 degrees", next: "Next page", back: "Back to the submissions" },
};
const drawn = (page: Page, n = 1) => page.locator(`[data-page="${n}"] canvas`).evaluate((c: HTMLCanvasElement) => {
  if (!c.width) return 0;
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; let k = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 170) k++;
  return k;
});

for (const [lang, width] of [["he", 1280], ["en", 1280], ["he", 375], ["en", 360]] as const) {
  test(`demo: every kind of file opens in place (${lang}, ${width}px)`, async ({ page, errors }) => {
    void errors;
    const L = T[lang];
    await page.setViewportSize({ width, height: 800 });
    await enterDemo(page, { lang }, "staff");
    await openGrading(page);
    await page.getByRole("button", { name: L.all }).first().click();
    const mine = page.getByRole("checkbox", { name: lang === "he" ? "רק שלי" : "Mine only" });
    if (await mine.count()) await mine.uncheck();
    const student = (i: number) => page.locator("ul li button[aria-current], ul li button").filter({ hasText: lang === "he" ? ["נועה לוי", "איתי כהן", "מאיה פרץ", "יונתן אזולאי", "שירה מזרחי"][i] : ["Noa Levi", "Itai Cohen", "Maya Peretz", "Jonathan Azoulay", "Shira Mizrahi"][i] }).first();
    const back = () => page.getByRole("button", { name: L.back }).click();
    const view = page.getByTestId("submission-viewer");

    await student(0).click();
    await expect(page.getByTestId("viewer-page")).toHaveValue("1"); await expect(page.getByTestId("viewer-pages")).toHaveText("/ 2");
    await expect.poll(() => drawn(page)).toBeGreaterThan(20);
    await expect(view.locator(".pdfText").first()).toContainText("Claim: array_sum");
    await view.getByRole("button", { name: L.next }).click();
    await expect(page.getByTestId("viewer-page")).toHaveValue("2");
    await view.getByRole("button", { name: L.rotate }).click();
    await expect(page.getByTestId("viewer-page")).toHaveValue("2");
    await expect.poll(() => drawn(page, 2)).toBeGreaterThan(20);
    await expectNoOverflow(page, "pdf");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-pdf-${lang}-${width}.png` });

    await back(); await student(1).click();
    // The first file of the ZIP is already open; the list is one press away.
    await expect(page.getByTestId("zip-list")).toHaveCount(0); await expect(view.locator(".sv-col .sv-body").first()).toBeVisible();
    await page.getByTestId("zip-files").click();
    await expect(page.getByTestId("zip-list").getByRole("button")).toHaveCount(5);
    await page.getByTestId("zip-list").getByText("sum.py").click();
    await expect(page.getByTestId("viewer-code")).toContainText("def array_sum(a):");
    expect(await page.getByTestId("viewer-code").evaluate((e) => getComputedStyle(e).direction)).toBe("ltr");
    await expectNoOverflow(page, "zip");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-zip-${lang}-${width}.png` });
    await page.getByTestId("zip-files").click(); await page.getByTestId("zip-list").getByText("tree.svg").click();
    await expect.poll(() => view.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
    await view.getByRole("button", { name: L.rotate }).click();
    await expectNoOverflow(page, "image");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-image-${lang}-${width}.png` });

    await back(); await student(3).click();
    await expect(view.getByText("1000 499500")).toBeVisible();
    await expectNoOverflow(page, "notebook");
    await back(); await student(4).click();
    await expect(view.locator("table td").first()).toHaveText("n");
    await expectNoOverflow(page, "docx");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-docx-${lang}-${width}.png` });
  });
}

for (const [lang, width] of [["he", 1440], ["en", 375]] as const) {
  test(`demo: marks, the marked PDF and AI suggestions (${lang}, ${width}px)`, async ({ page, errors }) => {
    void errors;
    const he = lang === "he", W = (a: string, b: string) => (he ? a : b);
    await page.setViewportSize({ width, height: 850 });
    await enterDemo(page, { lang }, "staff");
    await openGrading(page);
    await page.getByRole("button", { name: T[lang].all }).first().click();
    const mine = page.getByRole("checkbox", { name: W("רק שלי", "Mine only") });
    if (await mine.count()) await mine.uncheck();
    await page.getByRole("button", { name: new RegExp(W("נועה לוי", "Noa Levi")) }).first().click();
    await expect.poll(() => drawn(page)).toBeGreaterThan(20);
    await expect(page.locator("#grade-pane")).toHaveAttribute("aria-modal", "true"); // full screen from the start
    const layer = page.locator('[data-page="1"]').getByTestId("marks"), exp = page.getByTestId("export-marked");
    await expect(exp).toBeDisabled();
    const at = async (x: number, y: number) => { const b = (await layer.boundingBox())!; return [b.x + b.width * x, b.y + b.width * y] as const; };
    await page.keyboard.press("p");
    await page.mouse.move(...(await at(0.2, 0.3))); await page.mouse.down(); await page.mouse.move(...(await at(0.5, 0.33)), { steps: 6 }); await page.mouse.up();
    await expect(layer).toHaveAttribute("data-marks", "1");
    await page.keyboard.press("t"); await page.mouse.click(...(await at(0.3, 0.45))); await page.keyboard.type(W("חסר נימוק", "Reason missing")); await page.keyboard.press("Control+Enter");
    await page.getByRole("button", { name: W("חותמת", "Stamp"), exact: true }).click();
    await page.getByRole("button", { name: W("חותמת -2", "Stamp -2") }).click(); await page.mouse.click(...(await at(0.8, 0.2)));
    await expect(layer).toHaveAttribute("data-marks", "3");
    await expect(page.locator("#grade-pane")).toContainText("−2");
    // Zoom doesn't move marks: the same share of the page before and after.
    const spot = async () => { const b = (await layer.boundingBox())!, m = (await layer.locator(".mk-note").first().boundingBox())!; return [(m.x - b.x) / b.width, (m.y - b.y) / b.height]; };
    const before = await spot();
    await page.getByRole("button", { name: W("הגדלה", "Zoom in"), exact: true }).click(); await page.waitForTimeout(400);
    const after = await spot(); expect(after[0]).toBeCloseTo(before[0], 2); expect(after[1]).toBeCloseTo(before[1], 2);
    await page.keyboard.press("Control+z"); await expect(layer).toHaveAttribute("data-marks", "2");
    await page.keyboard.press("Control+y"); await expect(layer).toHaveAttribute("data-marks", "3");
    const got = page.waitForEvent("download"); await exp.click();
    const file = await got; expect(file.suggestedFilename()).toBe("hw_100_graded.pdf");
    const { readFileSync } = await import("node:fs"); expect(readFileSync((await file.path())!).subarray(0, 5).toString()).toBe("%PDF-");
    // AI suggestions: a clearly marked sample, one click into the feedback.
    await page.getByRole("button", { name: W("קבלת הצעות", "Get suggestions") }).click();
    const card = page.getByTestId("ai-review"); await expect(card.getByText(W("דוגמה מההדגמה", "Demo sample"))).toBeVisible();
    await card.getByRole("button", { name: W("הוסף למשוב", "Insert into Feedback") }).click();
    await expect(page.locator("#grade-pane textarea").first()).not.toHaveValue("");
    await expectNoOverflow(page, "desk");
    // The next student starts clean; coming back finds the marks again.
    await page.locator("body").evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await page.keyboard.press("j"); await expect(card.getByTestId("ai-result")).toHaveCount(0);
    await page.keyboard.press("k"); await expect(layer).toHaveAttribute("data-marks", "3"); await expect(page.getByTestId("ai-result")).toBeVisible();
    // Leaving the course forgets them.
    await page.keyboard.press("Escape"); const here = page.url(); await go(page, "#/courses"); await page.goto(here);
    await page.getByRole("button", { name: new RegExp(W("נועה לוי", "Noa Levi")) }).first().or(layer).first().click();
    await expect(layer).toHaveAttribute("data-marks", "0");
  });
}

for (const width of [1440, 360]) {
  test(`a deduction is one thing in the grade and on the page, save and next, and grading by question (${width}px)`, async ({ page, errors }) => {
    await page.setViewportSize({ width, height: 800 });
    await enterDemo(page, {}, "staff");
    await openGrading(page);
    await expect(page.locator('[data-tour="tabs"]').last().getByRole("tab")).toHaveCount(4);
    await expectNoOverflow(page, "list");
    await page.getByRole("button", { name: T.he.all }).first().click();
    const mine = page.getByRole("checkbox", { name: "רק שלי" }); if (await mine.count()) await mine.uncheck();
    await page.getByRole("button", { name: /נועה לוי/ }).first().click();
    await expect.poll(() => drawn(page)).toBeGreaterThan(20);
    const layer = page.locator('[data-page="1"]').getByTestId("marks"), total = page.getByTestId("desk-total"), chip = page.locator("button[aria-pressed]").filter({ hasText: "גלישה מהמערך" });
    // Written once: it takes points off, waits for its place on the page, and is in the feedback.
    await page.getByLabel("הורדה חדשה").fill("גלישה מהמערך -10"); await page.getByLabel("הורדה חדשה").press("Enter");
    await expect(chip).toHaveAttribute("aria-pressed", "true"); await expect(page.getByTestId("place-hint")).toContainText("גלישה מהמערך");
    const full = Number(await total.innerText()); expect(full).toBeGreaterThan(0);
    await layer.click({ position: { x: 120, y: 90 } });
    await expect(layer).toHaveAttribute("data-marks", "1"); await expect(page.getByTestId("place-hint")).toHaveCount(0); await expect(total).toHaveText(String(full));
    await expect(layer.locator(".mk-note")).toContainText("גלישה מהמערך");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/desk-${width}.png` });
    // Undo on the page gives the points back; redo takes them again; the chip clears the page.
    await page.getByRole("button", { name: "ביטול הפעולה" }).or(page.locator('[title*="Ctrl+Z"]')).first().click(); await expect(chip).toHaveAttribute("aria-pressed", "false");
    await page.locator('[title*="Ctrl+Y"]').click(); await expect(chip).toHaveAttribute("aria-pressed", "true");
    await chip.click(); await expect(layer).toHaveAttribute("data-marks", "0"); await expect(chip).toHaveAttribute("aria-pressed", "false");
    await chip.click(); await page.keyboard.press("Escape"); await expect(page.getByTestId("place-hint")).toHaveCount(0); await expect(page.locator("#grade-pane")).toHaveAttribute("aria-modal", "true");
    // Save and next: asks once, then moves on.
    const student = page.getByLabel("מעבר להגשה אחרת"), first = await student.inputValue();
    await page.getByTestId("save-next").click();
    const ask = page.getByRole("dialog", { name: "לשמור את הציון ב-Moodle?" }); await expect(ask).toContainText("גלישה מהמערך");
    await ask.getByRole("checkbox").check(); await ask.getByRole("button", { name: "כן, לשמור" }).click();
    await expect(student).not.toHaveValue(first);
    await expectNoOverflow(page, "desk");
    // By question: only that question, Enter goes on, and the next student opens at once.
    await page.getByRole("button", { name: T.he.back }).click();
    await page.getByRole("button", { name: "לפי שאלה" }).click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/list-${width}.png` });
    await page.getByRole("button", { name: /המשך מהמקום/ }).click();
    const score = page.locator("[data-scores] input"); await expect(score).toHaveCount(1);
    const who = await student.inputValue();
    await score.fill("7"); await score.press("Enter");
    await expect(student).not.toHaveValue(who); await expect(score).toHaveValue("");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/question-${width}.png` });
    expect(errors).toEqual([]);
  });
}

/* ---------- a real (mocked) Moodle ---------- */
const SITE = "https://moodle.example.org";
const EVIL = "<!doctype html><h1>mine</h1><script>window.top.pwned = 1; parent.pwned = 1</script>";
const FILES: Record<string, Buffer | Uint8Array> = {
  "hw.pdf": makePdf([["Submitted answer", "x = 1"], ["Second page"]]), "page.html": Buffer.from(EVIL), "code.zip": zipSync({ "main.cpp": strToU8("int main() {}") }),
};
async function moodle(page: Page, cors: boolean) {
  const hits: string[] = [];
  await page.route(`${SITE}/**`, async (r) => {
    const u = new URL(r.request().url()), headers = { "access-control-allow-origin": "*" };
    if (u.pathname.includes("pluginfile.php")) {
      hits.push(u.pathname);
      const name = decodeURIComponent(u.pathname.split("/").pop()!);
      return r.fulfill({ body: Buffer.from(FILES[name]), headers: { "access-control-allow-origin": cors ? "*" : "https://elsewhere.example", "content-type": "application/octet-stream", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'", "content-disposition": `attachment; filename="${name}"` } });
    }
    // What every Moodle tells the app before a login: the connect screen asks for it.
    if (u.pathname.endsWith("service-nologin.php")) return r.fulfill({ json: [{ error: false, data: { wwwroot: SITE, httpswwwroot: SITE, sitename: "Moodle", enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 2, launchurl: `${SITE}/admin/tool/mobile/launch.php` } }], headers });
    if (!u.pathname.endsWith("server.php")) return r.fulfill({ status: 404, body: "", headers });
    const fn = new URLSearchParams(r.request().postData() ?? "").get("wsfunction")!;
    const file = (n: string) => ({ filename: n, fileurl: `${SITE}/webservice/pluginfile.php/9/assignsubmission_file/submission_files/1/${n}` });
    const A: Record<string, unknown> = {
      core_webservice_get_site_info: { userid: 1, fullname: "Test TA", sitename: "Moodle", lang: "he", siteurl: SITE, functions: [] },
      core_enrol_get_users_courses: [{ id: 5, shortname: "CS1", fullname: "Intro CS" }],
      core_course_get_contents: [], core_calendar_get_action_events_by_timesort: { events: [] },
      core_course_get_user_administration_options: { courses: [{ id: 5, options: [{ name: "update", available: true }, { name: "gradebook", available: true }] }] },
      core_user_get_course_user_profiles: [{ id: 1, roles: [{ roleid: 3, name: "Teacher", shortname: "editingteacher" }] }],
      mod_assign_get_assignments: { courses: [{ id: 5, assignments: [{ id: 11, cmid: 21, name: "HW 1", intro: "", duedate: 0 }] }] },
      mod_assign_list_participants: [{ id: 2, fullname: "Student Two", submitted: true }],
      mod_assign_get_submissions: { assignments: [{ assignmentid: 11, submissions: [{ userid: 2, status: "submitted", timemodified: 1, plugins: [{ type: "file", fileareas: [{ files: Object.keys(FILES).map(file) }] }] }] }] },
      mod_assign_get_grades: { assignments: [] },
    };
    return r.fulfill({ json: A[fn] ?? { exception: "x", errorcode: "accessexception", message: "Access control exception" }, headers });
  });
  return hits;
}
async function connect(page: Page) {
  await prepare(page, { lang: "en" });
  await page.goto("./#/connect");
  const pin = page.getByLabel("PIN or passphrase (6+ characters)");
  await pin.or(page.getByRole("button", { name: /connect moodle/i }).first()).first().waitFor();
  if (!(await pin.isVisible())) await page.getByRole("button", { name: /connect moodle/i }).first().click();
  await pin.fill("test-pin-1"); await page.getByLabel("Confirm PIN").fill("test-pin-1");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(pin).toBeHidden({ timeout: 20_000 });
  await settle(page);
  if (!page.url().endsWith("#/connect")) await go(page, "#/connect");
  await page.locator("select").filter({ hasText: "Other Moodle site" }).selectOption({ label: "Other Moodle site…" });
  await page.getByLabel(/^Moodle site address/).fill(SITE);
  if (await page.locator("[data-connect-other][aria-expanded=false]").count()) await page.locator("[data-connect-other]").click();
  await page.getByRole("tab", { name: "Paste a token" }).or(page.getByRole("button", { name: "Paste a token" })).first().click();
  await page.getByLabel(/^Moodle web-service token/).fill("0123456789abcdef0123456789abcdef");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Intro CS").first()).toBeVisible({ timeout: 20_000 });
  const id = await page.evaluate(() => new Promise<string>((ok, no) => {
    const o = indexedDB.open("havruta");
    o.onerror = () => no(o.error);
    o.onsuccess = () => { const q = o.result.transaction("courses").objectStore("courses").getAll(); q.onsuccess = () => ok(q.result[0].id); };
  }));
  await go(page, `#/course/${encodeURIComponent(id)}?tab=staff&tool=grading`);
  await page.getByRole("button", { name: /Student Two/ }).click();
}
const view = (page: Page) => page.getByTestId("submission-viewer");
const show = (page: Page, name: string) => page.locator("#grade-pane").getByRole("tab", { name }).click();

test("Moodle forbids framing: the file still opens here, runs nothing and is kept nowhere", async ({ page, errors }) => {
  void errors;
  const hits = await moodle(page, true);
  await connect(page);
  await show(page, "hw.pdf");
  await expect(view(page).locator(".pdfText").first()).toContainText("Submitted answer");
  await expect.poll(() => drawn(page)).toBeGreaterThan(20);
  await show(page, "page.html");
  await expect(page.getByTestId("viewer-code")).toContainText("window.top.pwned = 1");
  expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
  await expect(view(page).locator("iframe")).toHaveCount(0);
  await show(page, "code.zip");
  await expect(page.getByTestId("viewer-code")).toContainText("int main() {}");
  // Back to a file already seen: from memory, no second request.
  await show(page, "hw.pdf");
  await expect(view(page).locator(".pdfText").first()).toContainText("Submitted answer");
  expect(hits.filter((h) => h.endsWith("hw.pdf"))).toHaveLength(1);
  // Nothing of the submission is left in any storage.
  const kept = await page.evaluate(async () => {
    const out: unknown[] = [{ ...localStorage }, { ...sessionStorage }];
    for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(r.url);
    for (const d of await indexedDB.databases()) out.push(await new Promise((ok) => {
      const o = indexedDB.open(d.name!);
      o.onsuccess = async () => { const all: unknown[] = []; for (const s of Array.from(o.result.objectStoreNames)) all.push(await new Promise((r) => { const q = o.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); })); ok(all); };
    }));
    return JSON.stringify(out);
  });
  expect(kept).toContain("Intro CS");
  expect(kept).not.toMatch(/pluginfile|pwned|Submitted answer|0123456789abcdef0123/);
});

test("Moodle also blocks fetching: a clear way out, and a downloaded file opens here", async ({ page }) => {
  await moodle(page, false);
  await connect(page);
  await show(page, "hw.pdf");
  const failed = page.getByTestId("viewer-failed");
  await expect(failed).toContainText("doesn't let other sites get files directly");
  await expect(failed.getByRole("button", { name: /Install the Havruta extension/ })).toBeVisible();
  await expect(failed.getByRole("link", { name: /Open in a new tab/ })).toBeVisible();
  await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-failed.png` });
  await failed.locator("input[type=file]").setInputFiles({ name: "mine.pdf", mimeType: "application/pdf", buffer: Buffer.from(FILES["hw.pdf"]) });
  await expect(view(page).locator(".pdfText").first()).toContainText("Submitted answer");
});

test("syncing one institution asks only that institution", async ({ page }) => {
  await moodle(page, true);
  await connect(page);
  // A second connected institution, straight into the device's data.
  const OTHER = "https://other.example.org", asked: string[] = [];
  await page.evaluate((site) => new Promise<void>((ok) => {
    const o = indexedDB.open("havruta");
    o.onsuccess = () => { const s = o.result.transaction("accounts", "readwrite").objectStore("accounts"), q = s.getAll(); q.onsuccess = () => { const a = q.result[0]; const w = s.put({ ...a, id: "other:1", siteUrl: site, institutionId: "custom", siteName: "Other U" }); w.onsuccess = () => ok(); }; };
  }), OTHER);
  page.on("request", (r) => { const u = new URL(r.url()); if (/\.example\.org$/.test(u.host)) asked.push(u.host); });
  await page.route(`${OTHER}/**`, (r) => r.abort());
  await page.goto("./#/courses"); await page.reload();
  const pin = page.locator('input[type="password"]').first(), buttons0 = page.getByRole("button", { name: /^Sync .+ only$/ }).first();
  await pin.or(buttons0).first().waitFor();
  if (await pin.isVisible()) { await pin.fill("test-pin-1"); await pin.press("Enter"); }
  await buttons0.waitFor(); await settle(page);
  const buttons = page.getByRole("button", { name: /^Sync .+ only$/ });
  await expect(buttons).toHaveCount(2);
  asked.length = 0;
  await buttons.first().click();
  await expect(page.getByText(/1 course synced/)).toBeVisible({ timeout: 15_000 });
  expect(new Set(asked)).toEqual(new Set(["moodle.example.org"]));
});

test("the marked file goes to the student's Moodle feedback with the grade, next to the files already there", async ({ page, errors }) => {
  void errors;
  await moodle(page, true);
  const saved: string[] = [], up: string[] = []; let on = "1", there = ["solution.pdf"];
  const json = (r: import("@playwright/test").Route, body: unknown) => r.fulfill({ json: body, headers: { "access-control-allow-origin": "*" } });
  await page.route(`${SITE}/**/feedback_files/**`, (r) => r.fulfill({ body: "old", headers: { "access-control-allow-origin": "*" } }));
  await page.route(`${SITE}/webservice/upload.php*`, async (r) => {
    const body = r.request().postDataBuffer()!.toString("latin1"), name = /filename="([^"]+)"/.exec(body)![1];
    up.push(name); return json(r, [{ itemid: 55, filename: name }]);
  });
  await page.route(`${SITE}/webservice/rest/server.php*`, async (r) => {
    const q = new URLSearchParams(r.request().postData() ?? ""), fn = q.get("wsfunction");
    if (fn === "mod_assign_get_assignments") return json(r, { courses: [{ id: 5, assignments: [{ id: 11, cmid: 21, name: "HW 1", intro: "", duedate: 0, grade: 50, configs: [{ plugin: "file", subtype: "assignfeedback", name: "enabled", value: on }] }] }] });
    if (fn === "mod_assign_get_submission_status") return json(r, { feedback: { plugins: [{ type: "file", fileareas: [{ area: "feedback_files", files: there.map((n) => ({ filename: n, fileurl: `${SITE}/webservice/pluginfile.php/9/assignfeedback_file/feedback_files/1/${n}` })) }] }] } });
    if (fn === "mod_assign_save_grade") { saved.push(q.toString()); there = [...new Set(up)]; return json(r, null); }
    return r.fallback();
  });
  await connect(page);
  await show(page, "hw.pdf");
  await expect.poll(() => drawn(page)).toBeGreaterThan(20);
  const layer = page.locator('[data-page="1"]').getByTestId("marks");
  await expect(page.locator("[data-attach]")).toHaveCount(0); // nothing marked, nothing to attach
  await page.keyboard.press("p");
  const b = (await layer.boundingBox())!;
  await page.mouse.move(b.x + 60, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + 160, b.y + 90, { steps: 5 }); await page.mouse.up();
  await expect(layer).toHaveAttribute("data-marks", "1");
  await expect(page.locator("[data-attach] input")).toBeChecked();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/attach.png` });
  await page.locator("[data-scores] input").first().fill("9");
  let downloads = 0; page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Save to Moodle" }).click();
  await expect(page.locator("[data-attach-confirm]")).toBeVisible();
  await expect(page.locator("[data-other-max]")).toContainText("4.5 out of 50"); // the rubric here is out of 100
  expect(up).toEqual([]); // nothing leaves before the confirmation
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/attach-confirm.png` });
  await page.getByRole("dialog", { name: /Save this grade/ }).getByRole("button", { name: /^Yes/ }).click();
  await expect(page.getByText("The grade and the marked file are in Moodle")).toBeVisible();
  expect(up).toEqual(["solution.pdf", "hw_graded.pdf"]);
  expect(saved).toHaveLength(1); expect(saved[0]).toContain("plugindata%5Bfiles_filemanager%5D=55");
  expect(new URLSearchParams(saved[0]).get("grade")).toBe("4.5");
  expect(downloads).toBe(0);
  // Switched off by the grader: the grade alone, and Moodle's files are left as they are.
  await page.getByTestId("attach-marked").click();
  await page.getByRole("button", { name: "Save to Moodle" }).click();
  await expect(page.locator("[data-attach-confirm]")).toHaveCount(0);
  await page.locator("[data-other-max] input").nth(1).check();
  await page.getByRole("dialog", { name: /Save this grade/ }).getByRole("button", { name: /^Yes/ }).click();
  await expect.poll(() => saved.length).toBe(2); expect(saved[1]).not.toContain("files_filemanager"); expect(new URLSearchParams(saved[1]).get("grade")).toBe("9");
  void on;
});
