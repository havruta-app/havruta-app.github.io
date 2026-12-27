import { describe, expect, it } from "vitest";
import { addressIssueUrl } from "../src/moodle/address";
import { moodleRoot } from "../src/moodle/institutions";

describe("the Moodle address", () => {
  it.each([
    ["https://moodle.x.ac.il/my/courses.php", "https://moodle.x.ac.il"],
    ["https://x.ac.il/moodle/login/index.php?a=1#b", "https://x.ac.il/moodle"],
    ["https://x.ac.il/moodle/course/view.php?id=5", "https://x.ac.il/moodle"],
    [" https://moodle.x.ac.il/ ", "https://moodle.x.ac.il"],
    ["https://moodle.x.ac.il/2026", "https://moodle.x.ac.il/2026"],
    ["https://my.x.ac.il", "https://my.x.ac.il"],
    ["https://", "https://"],
  ])("%s", (a, b) => expect(moodleRoot(a)).toBe(b));
  it("reports the institution and the site, nothing else from the address", () => {
    const u = new URL(addressIssueUrl("il-huji", "https://me:pw@moodle.x.ac.il/login/index.php?sesskey=SECRET"));
    expect(u.searchParams.get("body")).toContain("https://moodle.x.ac.il\n");
    expect(u.href).not.toMatch(/SECRET|pw/);
  });
});
