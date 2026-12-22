import { describe, expect, it } from "vitest";
import { matchCourses } from "../src/schedule/allCatalogs";
import { isOwnerDevice } from "../src/admin/useIsAdmin";

const cs = [{ code: "02340218", name: "מבני נתונים 1", groups: [] }, { code: "0368.2157", name: "Data Structures", groups: [] }, { code: "104031", name: "חשבון אינפיניטסימלי 1מ'", groups: [] }];
describe("admin catalog search", () => {
  it("matches by code digits and by name", () => {
    expect(matchCourses(cs, "234218").map((c) => c.code)).toEqual(["02340218"]);
    expect(matchCourses(cs, "36821").map((c) => c.code)).toEqual(["0368.2157"]);
    expect(matchCourses(cs, "data struct").map((c) => c.code)).toEqual(["0368.2157"]);
    expect(matchCourses(cs, "מבני").map((c) => c.code)).toEqual(["02340218"]);
    expect(matchCourses(cs, "x")).toEqual([]);
  });
  it("a device without the owner's key is never admin", async () => {
    expect(await isOwnerDevice()).toBe(false);
  });
});
