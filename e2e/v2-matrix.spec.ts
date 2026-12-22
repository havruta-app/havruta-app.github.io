/** Every v2 screen in every size, language and theme: opens, no errors, no sideways scrolling. */
import { demoTable, enterDemo, expect, expectNoOverflow, go, test, type Lang } from "./fixtures";
import { mkdirSync } from "fs";

const SHOTS = process.env.SHOTS; // a folder: also saves pictures there
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
for (const [w, h] of [[360, 780], [375, 812], [1440, 900]]) for (const lang of ["he", "en"] as Lang[]) for (const dark of [false, true]) for (const who of ["student", "staff"] as const)
  test(`v2 ${who} ${w}px ${lang} ${dark ? "dark" : "light"}`, async ({ page, errors }) => {
    await page.setViewportSize({ width: w, height: h });
    await enterDemo(page, { lang, dark }, who);
    const all = (await demoTable<{ id: string; moodleId: number; role?: string }>(page, "courses")).sort((a, b) => a.moodleId - b.moodleId);
    const c = `#/course/${encodeURIComponent((who === "staff" ? all.find((x) => x.role === "staff")! : all[0]).id)}`;
    const views: Record<string, string> = who === "staff"
      ? { factor: `${c}?tab=staff&tool=factor`, rubric: `${c}?tab=staff&tool=snippets`, queue: `${c}?tab=staff&tool=queue`, pulse: `${c}?tab=staff&tool=pulse`, preflight: `${c}?tab=staff&tool=preflight`, faq: `${c}?tab=staff&tool=faq` }
      : { home: "#/", generator: "#/schedule", tree: "#/schedule?tree=1", free: "#/free", miluim: "#/miluim", hours: "#/hours", reviews: `${c}?tab=reviews`, pack: `${c}?tab=materials&pack=1`, quota: `${c}?tab=assignments`, recordings: `${c}?tab=recordings`, syllabus: `${c}?tab=notes&view=syllabus`, scan: `${c}?tab=notes&view=syllabus&scan=1`, exam: `${c}?tab=examhub` };
    for (const [name, hash] of Object.entries(views)) {
      await go(page, "#/settings"); // each view opens fresh, as from a link
      await go(page, hash);
      await expect(page.locator("main")).not.toBeEmpty();
      await expectNoOverflow(page, `${name} ${w} ${lang}`);
      expect(errors, `errors on ${name}`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${w}-${lang}-${dark ? "d" : "l"}.png` });
    }
  });
