import { describe, expect, it } from "vitest";
import { blockEdit, enterEdit, lineEdit, wrapEdit, type Edit } from "../src/notes/edit";
import { parseBatch, unread } from "../src/study/batch";

/** "|" marks the selection (one = caret). */
const run = (src: string, f: (s: string, a: number, b: number) => Edit | null) => {
  const a = src.indexOf("|"), rest = src.slice(0, a) + src.slice(a + 1), j = rest.indexOf("|"), s = j < 0 ? rest : rest.slice(0, j) + rest.slice(j + 1), e = f(s, a, j < 0 ? a : j);
  if (!e) return null;
  const out = s.slice(0, e.from) + e.text + s.slice(e.to);
  return e.a === e.b ? `${out.slice(0, e.a)}|${out.slice(e.a)}` : `${out.slice(0, e.a)}|${out.slice(e.a, e.b)}|${out.slice(e.b)}`;
};
const bold = (s: string, a: number, b: number) => wrapEdit(s, a, b, "**"), italic = (s: string, a: number, b: number) => wrapEdit(s, a, b, "*");

describe("note editing", () => {
  it("wraps and unwraps", () => {
    expect(run("א |ב| ג", bold)).toBe("א **|ב|** ג");
    expect(run("א **|ב|** ג", bold)).toBe("א |ב| ג");
    expect(run("|**ב**|", bold)).toBe("|ב|");
    expect(run("|", bold)).toBe("**|**");
    expect(run("**|b|**", italic)).toBe("***|b|***"); // italic inside bold, not half of the bold
    expect(run("|x|", (s, a, b) => wrapEdit(s, a, b, "[[", "]]"))).toBe("[[|x|]]");
  });
  it("lists, headings and quotes, on and off", () => {
    expect(run("|a\nb|", (s, a, b) => lineEdit(s, a, b, "ol"))).toBe("|1. a\n2. b|");
    expect(run("|1. a\n2. b|", (s, a, b) => lineEdit(s, a, b, "ol"))).toBe("|a\nb|");
    expect(run("|1. a\n2. b|", (s, a, b) => lineEdit(s, a, b, "ul"))).toBe("|- a\n- b|");
    expect(run("x\nab|c", (s, a, b) => lineEdit(s, a, b, "h"))).toBe("x\n## ab|c");
    expect(run("|", (s, a, b) => lineEdit(s, a, b, "ul"))).toBe("- |");
  });
  it("Enter continues a list and an empty item ends it", () => {
    expect(run("- a|", enterEdit)).toBe("- a\n- |");
    expect(run("  2. ב|", enterEdit)).toBe("  2. ב\n  3. |");
    expect(run("- a\n- |", enterEdit)).toBe("- a\n|");
    expect(run("plain|", enterEdit)).toBeNull();
  });
  it("blocks get their own lines", () => {
    expect(run("a|b", (s, a, b) => blockEdit(s, a, b, "$$"))).toBe("a\n$$\n|\n$$\nb");
  });
});

describe("several cards at once", () => {
  it("reads questions, tables and cloze lines, and skips the rest", () => {
    const got = parseBatch("מה זה AVL? ; עץ מאוזן\nQ\tA\n\nhello\nThe height is {{c1::log n}}\nx - y");
    expect(got.map((c) => c.front.replace(/\[.*?\]/, "[…]"))).toEqual(["מה זה AVL?", "Q", expect.stringContaining("The height is"), "x"]);
    expect(got[0].back).toBe("עץ מאוזן");
    expect(parseBatch("B-tree - height ; log n\na; b\tc").map((c) => [c.front, c.back])).toEqual([["B-tree - height", "log n"], ["a; b", "c"]]);
    expect(unread("a ; b\nhello\n")).toEqual(["hello"]);
  });
});

describe("pasted cards with ::", () => {
  it("wins over ; and leaves C++ names alone", () => {
    expect(parseBatch("What does int x = 5; do? :: declares x")[0]).toMatchObject({ front: "What does int x = 5; do?", back: "declares x" });
    expect(parseBatch("std::vector ; a dynamic array")[0]).toMatchObject({ front: "std::vector", back: "a dynamic array" });
  });
});
