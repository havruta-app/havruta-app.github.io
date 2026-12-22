import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db, type Account } from "../src/db/db";
import { changeVisibility, forStudents, marksOf, moodleItemUrl, visibilityOf, visibilityWay } from "../src/moodle/visibility";

const site = (state: { visible: number; visibleoncoursepage?: number }, obey = true) => {
  const calls: [string, unknown][] = [];
  return { calls, client: {
    moduleInfo: vi.fn(async () => ({ cm: { id: 7, ...state } })),
    call: vi.fn(async (fn: string, p: { action: string }) => { calls.push([fn, p]); if (obey) { state.visible = /hide/.test(p.action) ? 0 : 1; state.visibleoncoursepage = 1; } return "" as never; }),
  } as unknown as Parameters<typeof changeVisibility>[0] };
};
afterEach(async () => { await db.kv.clear(); });

describe("what students see, as Moodle has it", () => {
  it("reads hidden items, link-only items and hidden sections", () => {
    expect(marksOf({ visible: 0, visibleoncoursepage: 1 })).toEqual({ hidden: true });
    expect(marksOf({ visible: "0" })).toEqual({ hidden: true });
    expect(marksOf({ visible: 1, visibleoncoursepage: 0 })).toEqual({ unlisted: true });
    expect(marksOf({ visible: 1, visibleoncoursepage: 1 })).toEqual({}); expect(marksOf({})).toEqual({});
    expect([visibilityOf({}), visibilityOf({ hidden: true }), visibilityOf({ unlisted: true }), visibilityOf({}, { hidden: true }), visibilityOf({ hidden: true }, { hidden: true })]).toEqual(["shown", "hidden", "link", "section", "section"]);
  });
  it("the student preview leaves all of them out", () => {
    const m = (id: number, x = {}) => ({ id, name: `${id}`, modname: "resource", ...x }), s = (id: string, x: object, modules: ReturnType<typeof m>[]) => ({ id, courseId: "c", name: id, summary: "", modules, ...x });
    expect(forStudents([s("a", {}, [m(1), m(2, { hidden: true }), m(3, { unlisted: true })]), s("b", { hidden: true }, [m(4)])]).map((x) => [x.id, x.modules.map((y) => y.id)])).toEqual([["a", [1]]]);
  });
});

describe("changing it", () => {
  it("something already hidden in Moodle is reported, not hidden again", async () => {
    const { client, calls } = site({ visible: 0 });
    expect(await changeVisibility(client, "core_course_edit_module", 5, 7, true)).toBe("already"); expect(calls).toEqual([]);
    expect(await changeVisibility(client, "", 5, 7, true)).toBe("already");
  });
  it("uses the call the site allows and checks the result", async () => {
    const a = site({ visible: 1 }); expect(await changeVisibility(a.client, "core_course_edit_module", 5, 7, true)).toBe("done"); expect(a.calls).toEqual([["core_course_edit_module", { action: "hide", id: 7 }]]);
    const b = site({ visible: 0 }); expect(await changeVisibility(b.client, "core_courseformat_update_course", 5, 7, false)).toBe("done"); expect(b.calls).toEqual([["core_courseformat_update_course", { action: "cm_show", courseid: 5, ids: [7] }]]);
    expect(await changeVisibility(site({ visible: 1 }, false).client, "core_course_edit_module", 5, 7, true)).toBe("refused");
    expect(await changeVisibility(site({ visible: 1 }).client, "", 5, 7, true)).toBe("refused");
  });
  it("asks the site once which call it allows; most allow none", async () => {
    const acc = { id: "x:1", siteUrl: "https://m.example/" } as Account, siteInfo = vi.fn(async () => ({ functions: [{ name: "core_course_get_contents" }] }) as never);
    expect(await visibilityWay(acc, { siteInfo })).toBe(""); expect(await visibilityWay(acc, { siteInfo })).toBe(""); expect(siteInfo).toHaveBeenCalledTimes(1);
    expect(await visibilityWay({ ...acc, id: "y:1" }, { siteInfo: async () => ({ functions: [{ name: "core_course_edit_module" }] }) as never })).toBe("core_course_edit_module");
    expect(moodleItemUrl(acc, 5, 7)).toBe("https://m.example/course/view.php?id=5#module-7"); expect(moodleItemUrl(acc, 5)).toBe("https://m.example/course/view.php?id=5");
  });
});
