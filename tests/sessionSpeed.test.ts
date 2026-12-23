// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";

const S = "https://moodle.example.ac.il", asked: string[] = [];
let course = "";
vi.mock("../src/moodle/extensionBridge", async (orig) => ({ ...(await orig<object>()),
  sessionHtml: async (_site: string, url: string) => { asked.push(url.slice(S.length)); return { html: url.includes("/course/view.php") ? course : "<html><body><div id='region-main'></div></body></html>", url }; } }));
const { SessionClient } = await import("../src/moodle/sessionAdapter");
const { dueInSession } = await import("../src/moodle/sync");

const mod = (id: number, kind: string) => `<li class="activity ${kind} modtype_${kind}" id="module-${id}"><a href="${S}/mod/${kind}/view.php?id=${id}"><span class="instancename">x${id}</span></a></li>`;
const page = (mods: string, extra = "") => `<html><body><div id="region-main"><ul class="topics"><li id="section-0" class="section main"><h3 class="sectionname">General</h3><ul class="section">${mods}</ul></li></ul>${extra}</div></body></html>`;
const run = async (html: string) => {
  asked.length = 0; course = html;
  const c = new SessionClient(S, { userId: 1, fullname: "x" });
  await c.administrationOptions([5]); const a = await c.assignments([5]).catch(() => null); await c.forumsByCourses([5]);
  return { a, lists: asked.filter((x) => /index\.php/.test(x)) };
};

describe("fewer pages in session mode", () => {
  beforeEach(() => { asked.length = 0; });
  it("doesn't ask for lists of what the course page shows it doesn't have", async () => {
    const r = await run(page(mod(1, "resource") + mod(2, "resource") + mod(3, "url")));
    expect(r.lists).toEqual([]);
    expect(r.a).toEqual({ courses: [{ id: 5, assignments: [] }] });
  });
  it("asks when it has them", async () => {
    expect((await run(page(mod(1, "assign") + mod(2, "resource") + mod(3, "forum")))).lists).toEqual(["/mod/assign/index.php?id=5", "/mod/forum/index.php?id=5"]);
  });
  it("asks when the page may not show everything", async () => {
    expect((await run(page(mod(1, "resource")))).lists).toHaveLength(2); // nearly empty
    const more = `<a href="${S}/course/view.php?id=5&amp;section=3">Week 3</a>`;
    expect((await run(page(mod(1, "resource") + mod(2, "resource") + mod(3, "url"), more))).lists).toHaveLength(2); // a page per section
  });
  it("reads courses of ended semesters once a day, and current or undated ones every time", () => {
    const now = Date.UTC(2026, 11, 23), at = (y: number, m: number) => Date.UTC(y, m, 1) / 1000, h = 3600_000;
    const all = [{ id: 1, startdate: at(2026, 9) }, { id: 2, startdate: at(2024, 9) }, { id: 3 }, { id: 4, startdate: at(2025, 2) }, { id: 5, startdate: at(2027, 2) }];
    expect(dueInSession(all, {}, now).map((c) => c.id)).toEqual([1, 2, 3, 4, 5]); // the first time: everything
    const read = Object.fromEntries(all.map((c) => [c.id, now - 2 * h]));
    expect(dueInSession(all, read, now).map((c) => c.id)).toEqual([1, 3, 5]);
    expect(dueInSession(all, { ...read, 4: now - 25 * h }, now).map((c) => c.id)).toEqual([1, 3, 4, 5]);
  });
  it("sees a course that is closed to students, and only that", async () => {
    const notice = (x: string) => `<html><body><div id="region-main"><div id="notice" class="box">${x}</div></div></body></html>`;
    for (const x of ["קורס זה אינו זמין כרגע לסטודנטים", "This course is currently unavailable to students"]) {
      asked.length = 0; course = notice(x);
      const c = new SessionClient(S, { userId: 1, fullname: "x" });
      expect((await c.administrationOptions([5])).courses).toEqual([]);
      expect([...c.closed]).toEqual([5]);
      await expect(c.contents(5)).rejects.toMatchObject({ code: "course_closed" });
    }
    // Real courses: one whose teacher wrote those words in it, and an empty one.
    for (const html of [page(mod(1, "resource") + "<p>קורס זה אינו זמין כרגע לסטודנטים</p>"), page("")]) {
      course = html;
      const c = new SessionClient(S, { userId: 1, fullname: "x" });
      await c.administrationOptions([5]);
      expect(c.closed.size).toBe(0);
    }
  });
});
