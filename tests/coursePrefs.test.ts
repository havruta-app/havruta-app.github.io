import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { courseName, isHidden, setAlias, setHidden, setPrefsCache, visibleCourses, PREFS_KEY } from "../src/courses/prefs";
import { getKV, setKV, type Assignment, type Course } from "../src/db/db";
import { mergeDeadlines } from "../src/reminders/index";

const course = (id: string, fullname: string) => ({ id, fullname, role: "student" } as unknown as Course);
const assign = (courseId: string, due: number) => ({ id: `${courseId}:a`, courseId, assignId: 1, name: "HW", duedate: due } as unknown as Assignment);

describe("course names of your own and hiding", () => {
  beforeEach(async () => { await setKV(PREFS_KEY, {}); setPrefsCache({}); });

  it("shows the alias, and Moodle's name without the long number when there is none", async () => {
    const c = course("x", "0368-2160-01 אלגוריתמים - סמסטר א׳");
    expect(courseName(c)).toBe("אלגוריתמים - סמסטר א׳");
    await setAlias("x", "  אלגוריתמים  ");
    expect(courseName(c)).toBe("אלגוריתמים");
    expect((await getKV<Record<string, unknown>>(PREFS_KEY, {})).x).toMatchObject({ alias: "אלגוריתמים" });
    await setAlias("x", "");
    expect(courseName(c)).toBe("אלגוריתמים - סמסטר א׳");
    expect((await getKV<Record<string, object>>(PREFS_KEY, {})).x).toEqual({ at: expect.any(Number) }); // cleared, and the other devices will know
  });

  it("hides and unhides without losing the alias", async () => {
    await setAlias("y", "פיזיקה");
    await setHidden("y", true);
    expect(isHidden("y")).toBe(true);
    expect(visibleCourses([course("y", "P"), course("z", "Z")]).map((c) => c.id)).toEqual(["z"]);
    await setHidden("y", false);
    expect(isHidden("y")).toBe(false);
    expect(courseName(course("y", "P"))).toBe("פיזיקה");
  });

  it("keeps hidden courses out of deadlines and names them by alias", async () => {
    const now = 1_800_000_000;
    const cs = [course("a", "Long A"), course("b", "Long B")];
    await setAlias("a", "A");
    await setHidden("b", true);
    const out = mergeDeadlines([assign("a", now + 100), assign("b", now + 200)], [], cs, now, now + 1000);
    expect(out.map((d) => [d.courseId, d.courseName])).toEqual([["a", "A"]]);
  });
});
