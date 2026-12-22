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
  he: { show: "תצוגה כאן", all: /^הכל/, lines: "קוד", rotate: "סיבוב ב-90 מעלות", next: "העמוד הבא", page: /עמ׳ 1 \/ 2/, page2: /עמ׳ 2 \/ 2/ },
  en: { show: "Preview here", all: /^All/, lines: "Code", rotate: "Rotate 90 degrees", next: "Next page", page: /p\. 1 \/ 2/, page2: /p\. 2 \/ 2/ },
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
    const show = (n = 0) => page.locator("#grade-pane").getByRole("button", { name: L.show }).nth(n).click();
    const view = page.getByTestId("submission-viewer");

    await student(0).click(); await show();
    await expect(page.getByTestId("viewer-page")).toHaveText(L.page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(20);
    await expect(view.locator(".pdfText").first()).toContainText("Claim: array_sum");
    await view.getByRole("button", { name: L.next }).click();
    await expect(page.getByTestId("viewer-page")).toHaveText(L.page2);
    await view.getByRole("button", { name: L.rotate }).click();
    await expect(page.getByTestId("viewer-page")).toHaveText(L.page2);
    await expect.poll(() => drawn(page, 2)).toBeGreaterThan(20);
    await expectNoOverflow(page, "pdf");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-pdf-${lang}-${width}.png` });

    await student(1).click(); await show();
    await expect(page.getByTestId("zip-list").getByRole("button")).toHaveCount(5);
    await page.getByTestId("zip-list").getByText("sum.py").click();
    await expect(page.getByTestId("viewer-code")).toContainText("def array_sum(a):");
    expect(await page.getByTestId("viewer-code").evaluate((e) => getComputedStyle(e).direction)).toBe("ltr");
    await expectNoOverflow(page, "zip");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-zip-${lang}-${width}.png` });
    await page.getByTestId("zip-list").getByText("tree.svg").click();
    await expect.poll(() => view.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
    await view.getByRole("button", { name: L.rotate }).click();
    await expectNoOverflow(page, "image");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-image-${lang}-${width}.png` });

    await student(3).click(); await show();
    await expect(view.getByText("1000 499500")).toBeVisible();
    await expectNoOverflow(page, "notebook");
    await student(4).click(); await show();
    await expect(view.locator("table td").first()).toHaveText("n");
    await expectNoOverflow(page, "docx");
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/viewer-docx-${lang}-${width}.png` });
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
  await pin.or(page.getByRole("button", { name: /start|begin/i }).first()).first().waitFor();
  if (!(await pin.isVisible())) await page.getByRole("button", { name: /start|begin/i }).first().click();
  await pin.fill("test-pin-1"); await page.getByLabel("Confirm PIN").fill("test-pin-1");
  await page.getByRole("button", { name: "Create vault" }).click();
  await expect(pin).toBeHidden({ timeout: 20_000 });
  await settle(page);
  if (!page.url().endsWith("#/connect")) await go(page, "#/connect");
  await page.locator("select").filter({ hasText: "Other Moodle site" }).selectOption({ label: "Other Moodle site…" });
  await page.getByLabel(/^Moodle site address/).fill(SITE);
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
const show = (page: Page, name: string) => page.locator("#grade-pane li").filter({ hasText: name }).getByRole("button", { name: "Preview here" }).click();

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
