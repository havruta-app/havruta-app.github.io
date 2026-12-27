import { describe, expect, it } from "vitest";
import { parseAnki, ankiTsv, clozeParts, expandCloze, toCards, cramQueue, cramNext, htmlToText, newCard } from "../src/study/srs";
import { review } from "../src/flashcards/fsrs";

describe("anki import", () => {
  it("round-trips our own export with Hebrew, math and tags", () => {
    const tsv = ankiTsv([{ front: "מה הסיבוכיות?\nשל דייקסטרה", back: "$O((V+E)\\log V)$", source: "הרצאה 4, עמ׳ 2", tags: ["גרפים", "exam"] }]);
    const back = parseAnki(tsv);
    expect(back).toEqual([{ front: "מה הסיבוכיות?\nשל דייקסטרה", back: "$O((V+E)\\log V)$", source: "הרצאה 4, עמ׳ 2", tags: ["גרפים", "exam"] }]);
  });
  it("reads Anki's plain-text export with HTML", () => {
    const anki = "#separator:tab\n#html:true\n#tags column:3\nשאלה<br>שנייה\t<b>תשובה</b> &amp; עוד\tחדו״א\n";
    expect(parseAnki(anki)).toEqual([{ front: "שאלה\nשנייה", back: "תשובה & עוד", source: undefined, tags: ["חדו״א"] }]);
  });
  it("reads a CSV with a header, quotes and a BOM, skipping empty rows", () => {
    const csv = '\uFEFFFront,Back,Tags\n"a, b","multi\nline",t1 t2\n,,\nq,"say ""hi"""\n';
    expect(parseAnki(csv)).toEqual([
      { front: "a, b", back: "multi\nline", source: undefined, tags: ["t1", "t2"] },
      { front: "q", back: 'say "hi"', source: undefined, tags: undefined },
    ]);
  });
  it("never keeps markup: scripts become text", () => {
    expect(htmlToText('<img src=x onerror="alert(1)">x<script>y</script>')).toBe("xy");
  });
});

describe("cloze", () => {
  it("parses hints and nested braces in math", () => {
    const p = clozeParts("הנגזרת של {{c1::$x^{2}$::חזקה}} היא {{c2::$2x$}}");
    expect(p.map((x) => [x.n, x.answer, x.hint])).toEqual([[1, "$x^{2}$", "חזקה"], [2, "$2x$", undefined]]);
  });
  it("one card per number; others revealed", () => {
    const cards = expandCloze("{{c1::דייקסטרה}} רץ ב-{{c2::$O(E\\log V)$}}", "הערה");
    expect(cards).toHaveLength(2);
    expect(cards[0].front).toBe("[…] רץ ב-$O(E\\log V)$");
    expect(cards[1].front).toBe("דייקסטרה רץ ב-[…]");
    expect(cards[1].back).toBe("דייקסטרה רץ ב-**$O(E\\log V)$**\n\nהערה");
  });
  it("same number twice hides both", () => {
    expect(expandCloze("{{c1::a}} ו-{{c1::b}}")[0].front).toBe("[…] ו-[…]");
  });
  it("import turns cloze rows into cards and keeps plain ones", () => {
    expect(toCards([{ front: "{{c1::x}} {{c2::y}}", back: "" }, { front: "q", back: "a" }])).toHaveLength(3);
    expect(parseAnki("{{c1::תל אביב}} היא עיר\t\n")).toHaveLength(1);
  });
});

describe("cram", () => {
  const c = (id: string, p = {}) => ({ ...newCard({ courseId: "c", front: id, back: "" }, 0), id, ...p });
  it("filters marked and hard without touching the schedule", () => {
    const cards = [c("a", { marked: true }), c("b", { ease: 2.0 }), c("d", { difficulty: "hard" as const }), c("e")];
    expect(cramQueue(cards, "marked").map((x) => x.id)).toEqual(["a"]);
    expect(cramQueue(cards, "hard").map((x) => x.id).sort()).toEqual(["b", "d"]);
    expect(cramQueue(cards, "all")).toHaveLength(4);
    expect(cards[0].due).toBe(0);
  });
  it("missed cards come back three later", () => {
    expect(cramNext([1, 2, 3, 4, 5], false)).toEqual([2, 3, 4, 1, 5]);
    expect(cramNext([1, 2], false)).toEqual([2, 1]);
    expect(cramNext([1, 2], true)).toEqual([2]);
  });
  it("a normal review sets the next day, cram does not", () => { expect(review(c("z"), "good", 0).interval).toBe(3); });
});
