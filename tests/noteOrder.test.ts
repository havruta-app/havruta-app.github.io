import { describe, expect, it } from "vitest";
import { choices, passes, sorted, typeOf } from "../src/notes/order";

const DAY = 864e5, now = 1e12, he = new Intl.Collator("he", { numeric: true });
const file = (name: string, at = now, kind = "other", paper?: string) => ({ kind: "file" as const, title: name.replace(/\.\w+$/, ""), at, file: { name, kind, paper } }), note = (title: string, at = now) => ({ kind: "note" as const, title, at });

describe("order and kinds inside a notebook", () => {
  it("tells the kinds apart by the name of the file", () => {
    const is = (n: string, k?: string, p?: string) => typeOf(file(n, now, k, p));
    expect([is("הרצאה 1.PDF"), is("a.pptx", "office"), is("a.ppt"), is("a.docx", "office"), is("a.doc"), is("a.xlsx"), is("a.csv", "text"), is("a.HEIC"), is("a.py", "text"), is("a.zip"), is("v1.2 final"), is("scan", "pdf"), is("page.pdf", "pdf", "lined")])
      .toEqual(["pdf", "slides", "slides", "doc", "doc", "sheet", "sheet", "image", "code", "other", "other", "pdf", "canvas"]);
    expect(typeOf(note("x.pdf"))).toBe("note");
  });
  it("sorts by time to the minute, by name with numbers in order, and by kind", () => {
    const l = [file("הרצאה 10.pdf", now - 60_000), note("הרצאה 2", now), file("הרצאה 1.pptx", now - DAY)], names = (s: Parameters<typeof sorted>[1]) => sorted(l, s, he).map((x) => x.title);
    expect(names("newest")).toEqual(["הרצאה 2", "הרצאה 10", "הרצאה 1"]); expect(names("oldest")).toEqual(["הרצאה 1", "הרצאה 10", "הרצאה 2"]);
    expect(names("name")).toEqual(["הרצאה 1", "הרצאה 2", "הרצאה 10"]); expect(names("type")).toEqual(["הרצאה 2", "הרצאה 10", "הרצאה 1"]); expect(l[0].title).toBe("הרצאה 10");
  });
  it("offers only what is there, and only when it changes something", () => {
    expect(choices([], now)).toEqual([]); expect(choices([note("a"), note("b")], now)).toEqual([]);
    expect(choices([note("a"), note("b", now - 30 * DAY)], now)).toEqual(["all", "recent"]);
    expect(choices([file("a.pptx"), note("b"), file("c.pdf")], now)).toEqual(["all", "note", "pdf", "slides"]);
    expect(passes(file("a.pdf", now - 13 * DAY), "recent", now)).toBe(true); expect(passes(file("a.pdf", now - 15 * DAY), "recent", now)).toBe(false);
  });
});
