import { describe, expect, it } from "vitest";
import { chunkPages, fixVisualHebrew, looksVisualHebrew, search, terms, tokenize } from "../src/study/search";
import { ankiTsv, newCard, studyDay, parseJsonArray, review, validCards, validQuiz } from "../src/study/srs";
import { kindOf, officeXmlText, textPages } from "../src/study/extract";

const meta = { docId: "d1", courseId: "c1", docTitle: "lec1.pdf" };

describe("search", () => {
  it("tokenizes Hebrew and English, strips niqqud and adds prefix-less forms", () => {
    expect(tokenize("Dijkstra בַּגרף")).toEqual(["dijkstra", "בגרף", "גרף"]);
    expect(terms("והגרף")).toEqual(["והגרף", "הגרף", "גרף"]);
    expect(terms("בית")).toEqual(["בית"]); // too short to strip
  });

  it("chunks pages with overlap and keeps page numbers", () => {
    const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ");
    const chunks = chunkPages([{ n: 3, text: long }, { n: 4, text: "" }], meta, 400, 80);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((c) => c.page === 3 && c.text.length <= 400)).toBe(true);
    // Overlap: the start of each chunk repeats the end of the previous one.
    const first = chunks[1].text.split(" ")[0];
    expect(chunks[0].text.split(" ")).toContain(first);
    expect(chunks.map((c) => c.text).join(" ")).toContain("word299");
  });

  it("finds the right page, matching a Hebrew word with a prefix", () => {
    const chunks = chunkPages([
      { n: 1, text: "מבוא לקורס ונהלים" },
      { n: 2, text: "אלגוריתם דייקסטרה מוצא מסלולים קצרים בגרף ממושקל" },
      { n: 3, text: "מיון מהיר ומיון מיזוג" },
    ], meta);
    const hits = search(chunks, "מה עושה דייקסטרה על גרף?");
    expect(hits[0].chunk.page).toBe(2);
    expect(search(chunks, "quantum entanglement")).toEqual([]);
  });

  it("detects and fixes visual (reversed) Hebrew", () => {
    const logical = Array.from({ length: 12 }, () => "שלום עולם מים חיים").join(" ");
    const visual = fixVisualHebrew(logical);
    expect(looksVisualHebrew(visual)).toBe(true);
    expect(looksVisualHebrew(logical)).toBe(false);
    expect(fixVisualHebrew(visual)).toBe(logical);
  });
});

describe("flashcards (SM-2) and Anki", () => {
  it("grows intervals on success and resets on a lapse", () => {
    const now = 0, DAY = 86_400_000;
    let c = newCard({ courseId: "c1", front: "f", back: "b" }, now);
    c = review(c, "good", now); expect(c.interval).toBe(1);
    c = review(c, "good", now); expect(c.interval).toBe(6);
    c = review(c, "good", now); expect(c.interval).toBe(15);
    expect(c.due).toBe(studyDay(now, 15)); expect(Math.abs(c.due - 15 * DAY)).toBeLessThan(DAY + 5 * 3_600_000);
    const easy = review(c, "easy", now);
    expect(easy.interval).toBeGreaterThan(review(c, "good", now).interval);
    const lapse = review(c, "again", now);
    expect([lapse.reps, lapse.interval]).toEqual([0, 1]);
    expect(lapse.ease).toBeGreaterThanOrEqual(1.3);
  });

  it("exports tab-separated text with safe fields", () => {
    const tsv = ankiTsv([{ front: "a\tb", back: "line1\nline2", source: "lec1.pdf, p. 2" }]);
    expect(tsv.split("\n")[4]).toBe("a b\tline1<br>line2\tlec1.pdf, p. 2\t");
    expect(tsv.startsWith("#separator:tab\n")).toBe(true);
  });

  it("reads and validates the model's JSON", () => {
    const raw = parseJsonArray('Here you go:\n```json\n[{"front":"Q","back":"A","sourceRef":"x, p. 1","difficulty":"hard"},{"front":""}]\n```');
    expect(validCards(raw)).toEqual([{ front: "Q", back: "A", source: "x, p. 1", difficulty: "hard" }]);
    expect(parseJsonArray("no json here")).toBeNull();
    const quiz = validQuiz([
      { q: "2+2?", options: ["3", "4"], answer: 1, explain: "math" },
      { q: "bad index", options: ["a", "b"], answer: 5, explain: "" },
      { q: "Define a graph", answer: "A set of vertices and edges", explain: "" },
    ]);
    expect(quiz.map((x) => x.q)).toEqual(["2+2?", "Define a graph"]);
  });
});

describe("extraction helpers", () => {
  it("knows which files it can read", () => {
    expect(kindOf("Lec 3.PDF")).toBe("pdf");
    expect(kindOf("slides.pptx")).toBe("pptx");
    expect(kindOf("hw.py")).toBe("text");
    expect(kindOf("movie.mp4")).toBeNull();
  });

  it("reads Office XML paragraphs and entities", () => {
    const xml = '<p:sp><a:p><a:r><a:t>Big-O &amp; Θ</a:t></a:r><a:r><a:t xml:space="preserve"> notation</a:t></a:r></a:p><a:p><a:r><a:t>שקף 2</a:t></a:r></a:p></p:sp>';
    expect(officeXmlText(xml, "a:p", "a:t")).toBe("Big-O & Θ notation\nשקף 2");
  });

  it("splits code into pages and reads notebooks", () => {
    expect(textPages(Array.from({ length: 130 }, (_, i) => `line ${i}`).join("\n"), "a.py")).toHaveLength(3);
    const nb = JSON.stringify({ cells: [{ cell_type: "code", source: ["import x\n", "x()"] }] });
    expect(textPages(nb, "n.ipynb")[0].text).toBe("import x\nx()");
  });
});
