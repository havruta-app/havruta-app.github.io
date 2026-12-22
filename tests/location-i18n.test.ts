import { describe, expect, it } from "vitest";
import { badLocation } from "../src/lib/safe";
// @ts-expect-error plain JS tool
import { missingUsed } from "../tools/check-i18n.mjs";

describe("office hours location", () => {
  it("accepts a place, an https link or nothing", () => {
    for (const x of ["", "טאוב 301", "Taub 301", "חדר: 12", "https://zoom.us/j/1"]) expect(badLocation(x), x).toBe(false);
  });
  it("refuses unsafe or half-written links", () => {
    for (const x of ["http://zoom.us/j/1", "javascript:alert(1)", " www.zoom.us/j/1", "data:text/html,x", "zoom://1"]) expect(badLocation(x), x).toBe(true);
  });
});

describe("texts the code asks for", () => {
  const dict = { board: { title: "x", tool: { pen: "x" }, count_one: "x", count_other: "x" } };
  it("reports a key no dictionary has", () => {
    expect(missingUsed('t("board.undo") t(`gone.${x}`)', dict)).toEqual(["board.undo", "gone.*"]);
  });
  it("accepts plurals, groups and built keys", () => {
    expect(missingUsed('t("board.title") t("board.count", { count }) t("board.tool") t(`board.tool.${x}`)', dict)).toEqual([]);
  });
});
