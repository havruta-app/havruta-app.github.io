import { describe, expect, it } from "vitest";
import { replyHtml, replySubject, threadOrder } from "../src/moodle/forums";

describe("forum replies", () => {
  it("orders posts as a thread with depth", () => {
    const p = (id: number, parentid: number, time: number) => ({ id, parentid, time, depth: 0 });
    const out = threadOrder([p(1, 0, 1), p(4, 2, 9), p(2, 1, 2), p(3, 1, 3), p(5, 99, 4)]);
    expect(out.map((x) => [x.id, x.depth])).toEqual([[1, 0], [2, 1], [4, 2], [3, 1], [5, 0]]);
  });
  it("escapes the reply and keeps paragraphs", () => {
    expect(replyHtml(" <b>hi</b> & \"x\"\nline2\n\npara2 ")).toBe("<p>&lt;b&gt;hi&lt;/b&gt; &amp; &quot;x&quot;<br>line2</p><p>para2</p>");
  });
  it("prefixes Re: once", () => {
    expect(replySubject("שאלה")).toBe("Re: שאלה");
    expect(replySubject("Re: שאלה")).toBe("Re: שאלה");
  });
});
