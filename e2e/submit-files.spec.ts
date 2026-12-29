/** A student hands in files: any type when the lecturer didn't restrict, the lecturer's own rules when they did. */
import { expect, expectNoOverflow, go, prepare, settle, test } from "./fixtures";
import type { Page } from "@playwright/test";

const SITE = "https://moodle.example.org";
type Cfg = Record<string, string>;
interface Site { cfg: Cfg; up: { name: string; itemid: string; body: string }[]; saved: string[]; kept: string[]; refuse?: unknown; warn?: unknown[]; drop?: string; drafts?: number; status?: string }

async function student(page: Page, cfg: Cfg, lang: "he" | "en" = "en", drafts: number | undefined = 1): Promise<Site> {
  const s: Site = { drafts, status: "new", cfg, up: [], saved: [], kept: [] };
  const headers = { "access-control-allow-origin": "*" };
  await page.route(`${SITE}/**`, async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith("service-nologin.php")) return r.fulfill({ json: [{ error: false, data: { wwwroot: SITE, httpswwwroot: SITE, sitename: "Moodle", enablewebservices: 1, enablemobilewebservice: 1, typeoflogin: 2, launchurl: `${SITE}/admin/tool/mobile/launch.php` } }], headers });
    if (u.pathname.endsWith("upload.php")) {
      if (s.refuse) return r.fulfill({ json: s.refuse, headers });
      const body = r.request().postDataBuffer()!.toString("utf8");
      s.up.push({ name: /filename="([^"]+)"/.exec(body)![1], itemid: /name="itemid"\r\n\r\n(\d+)/.exec(body)![1], body });
      return r.fulfill({ json: [{ itemid: 77 }], headers });
    }
    if (!u.pathname.endsWith("server.php")) return r.fulfill({ status: 404, body: "", headers });
    const q = new URLSearchParams(r.request().postData() ?? ""), fn = q.get("wsfunction")!;
    if (fn === "mod_assign_save_submission") {
      if (s.warn) return r.fulfill({ json: s.warn, headers });
      s.saved.push(q.toString()); s.kept = s.up.map((x) => x.name).filter((n) => n !== s.drop);
      s.status = s.drafts ? "draft" : "submitted";
      return r.fulfill({ json: [], headers });
    }
    const A: Record<string, unknown> = {
      core_webservice_get_site_info: { userid: 1, fullname: "Test Student", sitename: "Moodle", lang: "he", siteurl: SITE, functions: [] },
      core_enrol_get_users_courses: [{ id: 5, shortname: "CS1", fullname: "Intro CS" }],
      core_course_get_contents: [], core_calendar_get_action_events_by_timesort: { events: [] },
      core_course_get_user_administration_options: { courses: [{ id: 5, options: [] }] },
      core_user_get_course_user_profiles: [{ id: 1, roles: [{ roleid: 5, name: "Student", shortname: "student" }] }],
      mod_assign_get_assignments: { courses: [{ id: 5, assignments: [{ id: 11, cmid: 21, name: "HW 1", intro: "", duedate: 0, submissiondrafts: s.drafts, configs: Object.entries(s.cfg).map(([name, value]) => ({ plugin: "file", subtype: "assignsubmission", name, value })) }] }] },
      mod_assign_get_submission_status: { lastattempt: { submission: { status: s.status, plugins: [{ type: "file", fileareas: [{ area: "submission_files", files: s.kept.map((filename) => ({ filename, fileurl: "", filesize: 2048 })) }] }] } } },
    };
    return r.fulfill({ json: A[fn] ?? { exception: "x", errorcode: "accessexception", message: "Access control exception" }, headers });
  });
  await prepare(page, { lang: "en" });
  await page.goto("./#/connect");
  const pin = page.getByLabel("PIN or passphrase (6+ characters)"), start = page.getByRole("button", { name: /connect moodle/i }).first();
  await pin.or(start).first().waitFor();
  if (!(await pin.isVisible())) await start.click();
  await pin.fill("test-pin-1"); await page.getByLabel("Confirm PIN").fill("test-pin-1");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(pin).toBeHidden({ timeout: 20_000 });
  await settle(page);
  if (!page.url().endsWith("#/connect")) await go(page, "#/connect");
  await page.locator("select").filter({ hasText: "Other Moodle site" }).selectOption({ label: "Other Moodle site…" });
  await page.getByLabel(/^Moodle site address/).fill(SITE);
  if (await page.locator("[data-connect-other][aria-expanded=false]").count()) await page.locator("[data-connect-other]").click();
  await page.getByLabel(/^Moodle web-service token/).fill("0123456789abcdef0123456789abcdef");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Intro CS").first()).toBeVisible({ timeout: 20_000 });
  const id = await page.evaluate(() => new Promise<string>((ok) => { const o = indexedDB.open("havruta"); o.onsuccess = () => { const q = o.result.transaction("courses").objectStore("courses").getAll(); q.onsuccess = () => ok(q.result[0].id); }; }));
  if (lang === "he") await page.addInitScript(() => localStorage.setItem("havruta.lang", "he"));
  await go(page, `#/course/${encodeURIComponent(id)}?tab=assignments`);
  if (lang === "he") { await page.reload(); const p = page.locator('input[type="password"]').first(); await p.fill("test-pin-1"); await p.press("Enter"); await settle(page); }
  await page.getByRole("button", { name: lang === "he" ? "הגשה…" : "Submit…" }).click();
  await expect(page.locator("[data-dropzone]")).toBeVisible();
  return s;
}
const input = (page: Page) => page.locator("[data-dropzone] input[type=file]");
const file = (name: string, text = "x") => ({ name, mimeType: "", buffer: Buffer.from(text) });
const save = (page: Page) => page.getByRole("button", { name: "Save as draft in Moodle" });
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.locator("[data-submit]").screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test("no restriction: a Colab notebook and the rest go up together, by their own names", async ({ page, errors }) => {
  void errors;
  const s = await student(page, { enabled: "1", filetypeslist: "", maxfilesubmissions: "20", maxsubmissionsizebytes: "0" });
  await expect(input(page)).not.toHaveAttribute("accept");
  await expect(page.locator("[data-types]")).toContainText("Colab/Jupyter");
  const names = ["hw1.ipynb", "slides.pptx", "main.m", "code.tar.gz", "all.7z"];
  await input(page).setInputFiles([file(names[0], '{"cells":[]}'), file(names[1]), file(names[2])]);
  await input(page).setInputFiles([file(names[3]), file(names[4])]);
  await expect(page.locator("[data-chosen] li")).toHaveCount(5);
  await expect(page.locator("[data-kind=notebook]")).toContainText("Jupyter");
  await save(page).click();
  await expect(page.getByText("Draft saved in Moodle.")).toBeVisible();
  expect(s.up.map((x) => x.name)).toEqual(names);
  expect(s.up.map((x) => x.itemid)).toEqual(["0", "77", "77", "77", "77"]); // one draft area for all
  expect(s.up[0].body).toContain('{"cells":[]}');
  expect(s.saved).toHaveLength(1); expect(new URLSearchParams(s.saved[0]).get("plugindata[files_filemanager]")).toBe("77");
  await expect(page.locator("[data-kept] li")).toHaveCount(5);
});

test("dropping a notebook with no type works like choosing it", async ({ page, errors }) => {
  void errors;
  await student(page, { enabled: "1" });
  const dt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(["{}"], "dropped.ipynb")); return d; });
  await page.locator("[data-dropzone]").dispatchEvent("drop", { dataTransfer: dt });
  await expect(page.locator("[data-chosen] [data-kind=notebook]")).toContainText("dropped.ipynb");
});

test("the lecturer's types, number and size are kept to before anything is sent", async ({ page, errors }) => {
  void errors;
  const s = await student(page, { enabled: "1", filetypeslist: ".ipynb,presentation", maxfilesubmissions: "2", maxsubmissionsizebytes: "1024" });
  await expect(page.locator("[data-types]")).toContainText(".ipynb, .gslides, .odp");
  await input(page).setInputFiles([file("HW.IPYNB"), file("a.pdf")]);
  await expect(page.getByRole("alert")).toContainText("a.pdf"); await expect(save(page)).toBeDisabled();
  await page.getByRole("button", { name: "Remove a.pdf" }).click();
  await expect(save(page)).toBeEnabled();
  await input(page).setInputFiles([file("big.pptx", "x".repeat(1025))]);
  await expect(page.getByRole("alert")).toContainText("1 KB");
  await input(page).setInputFiles([file("big.pptx"), file("c.odp")]);
  await expect(page.getByRole("alert")).toContainText("Up to 2 files");
  expect(s.up).toEqual([]);
});

test("a refusal or a file Moodle left out is said, never 'saved'", async ({ page, errors }) => {
  void errors;
  const s = await student(page, { enabled: "1" });
  const saved = page.getByText("Draft saved in Moodle."), alert = page.getByRole("alert");
  await input(page).setInputFiles([file("a.ipynb"), file("b.zip")]);
  s.refuse = [{ filename: "a.ipynb", errortype: "fileoversized", error: "The file is too large" }];
  await save(page).click(); await expect(alert).toContainText("The file is too large"); await expect(saved).toHaveCount(0);
  s.refuse = undefined; s.warn = [{ item: "The due date has passed", itemid: 11, warningcode: "couldnotsavesubmission", message: "Could not save submission." }];
  await save(page).click(); await expect(alert).toContainText("The due date has passed"); await expect(saved).toHaveCount(0);
  s.warn = undefined; s.drop = "b.zip"; s.up = [];
  await save(page).click(); await expect(alert).toContainText("without these files: b.zip"); await expect(saved).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Submit for grading" })).toHaveCount(0);
});

for (const lang of ["en", "he"] as const) test(`no drafts: the button says it hands in, and only after a confirmation (${lang})`, async ({ page, errors }) => {
  void errors;
  if (lang === "he") await page.setViewportSize({ width: 375, height: 850 });
  const he = lang === "he", s = await student(page, { enabled: "1" }, lang, 0);
  const hand = page.locator("[data-submit]").getByRole("button", { name: he ? "הגשה לבדיקה" : "Submit for grading" });
  await expect(hand).toBeVisible();
  await expect(page.getByRole("button", { name: he ? "שמירה כטיוטה ב-Moodle" : "Save as draft in Moodle" })).toHaveCount(0);
  await input(page).setInputFiles([file("a.ipynb")]);
  await expect(hand).toBeDisabled();
  await page.locator("[data-direct] input").check(); await expectNoOverflow(page, "direct"); await shot(page, `direct-${lang}`);
  await hand.click();
  await expect(page.getByText(he ? "הוגש לבדיקה." : "Submitted for grading.")).toBeVisible();
  expect(s.saved).toHaveLength(1); await expect(hand).toBeDisabled(); // a second one asks again
  await expect(page.locator("[data-submit]")).not.toContainText(he ? "הטיוטה נשמרה" : "Draft saved");
});

test("pressed before Moodle said there are no drafts: nothing is sent without a confirmation", async ({ page, errors }) => {
  void errors;
  const s = await student(page, { enabled: "1" });
  await input(page).setInputFiles([file("a.ipynb")]);
  // Moodle's answer never came when the form opened, and now it says there are none.
  await page.getByRole("button", { name: "Submit…" }).click();
  let hold = () => {}; const wait = new Promise<void>((ok) => { hold = ok; }); s.drafts = 0;
  await page.route(`${SITE}/webservice/rest/server.php*`, async (r) => { if ((r.request().postData() ?? "").includes("mod_assign_get_assignments")) await wait; return r.fallback(); });
  await page.getByRole("button", { name: "Submit…" }).click();
  await input(page).setInputFiles([file("a.ipynb")]);
  await save(page).click(); hold();
  await expect(page.getByRole("alert")).toContainText("no drafts");
  expect(s.up).toEqual([]); expect(s.saved).toEqual([]);
});

for (const width of [1280, 375]) test(`Hebrew, ${width}px: the list fits`, async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width, height: 850 });
  await student(page, { enabled: "1", maxfilesubmissions: "20", maxsubmissionsizebytes: "20971520" }, "he");
  await expect(page.locator("[data-types]")).toHaveText("כל סוגי הקבצים (PDF, Word, מצגות, Colab/Jupyter, קוד, ZIP ועוד)");
  await input(page).setInputFiles(["תרגיל_בית_1_מבני_נתונים_גרסה_סופית_מתוקנת_מאוד.ipynb", "מצגת.pptx", "דוח.docx", "נתונים.xlsx", "main.py", "code.tar.gz", "a.pdf", "a.png", "a.mat"].map((n) => file(n)));
  await expect(page.locator("[data-chosen] li")).toHaveCount(9);
  await expectNoOverflow(page, "submit"); await shot(page, `submit-he-${width}`);
});
