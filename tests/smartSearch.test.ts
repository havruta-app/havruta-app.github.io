import { describe, expect, it } from "vitest";
import { searchTexts, smartRank } from "../src/search/fuzzy";
import { chunkPages, search } from "../src/study/search";
import { alike, conceptGraph } from "../src/notes/concepts";
import { findRecordings, setLearned } from "../src/moodle/recordings";
import { otherKeyboard } from "../src/algorithms/hebrewText";

const it_ = (id: string, title: string, extra = "") => ({ id, title, extra });
const list = [it_("c1", 'חשבון דיפרנציאלי ואינטגרלי 1מ'), it_("c2", "מבני נתונים 1"), it_("c3", "מערכות הפעלה"), it_("a1", "מטלה 3", "מבני נתונים 1"), it_("e", "Settings"), it_("p", "הסתברות מ")];
const ids = (q: string, recent: string[] = []) => smartRank(q, list, 10, recent).list.map((x) => x.id);
describe("quick search", () => {
  it("finds a course by the name students use", () => { expect(ids("חדוא")[0]).toBe("c1"); expect(ids('חדו"א')[0]).toBe("c1"); expect(ids("data structures")).toContain("c2"); expect(ids("מעה")).toContain("c3"); });
  it("reads a wrong keyboard, says so, and only when nothing else is found", () => {
    expect(smartRank("jsut", list)).toMatchObject({ asked: "חדוא", list: [{ id: "c1" }] });
    expect(smartRank("ncbh b,ubho", list).list[0].id).toBe("c2"); expect(smartRank("ךקאשםע", list).list).toEqual([]);
    expect(smartRank("דקאאןמעד", list)).toMatchObject({ asked: "settings", list: [{ id: "e" }] });
    expect(smartRank("settings", list).asked).toBeUndefined(); expect(otherKeyboard("week שבוע")).toBeNull();
  });
  it("finds other forms of a word, and recent things win ties", () => { expect(ids("מטלות")).toEqual(["a1"]); expect(ids("בהסתברות")).toEqual(["p"]); expect(ids("מבני", ["a1"])[0]).toBe("c2"); });
});
describe("search inside texts", () => {
  const n = (title: string, body: string, at = 0) => ({ title, body, at });
  const notes = [n("רשימות", "עץ AVL מאוזן תמיד"), n("עצי AVL", "סיבובים"), n("גרפים", "מסלולים קצרים ביותר"), n("Calculus", "limits")];
  const go = (q: string) => searchTexts(q, notes, (x) => [[x.title, 5], [x.body, 1]], (x) => x.at).list.map((x) => x.title);
  it("a title beats the body, forms and half-typed words count, all words are needed", () => { expect(go("עצי avl")).toEqual(["עצי AVL"]); expect(go("avl")[0]).toBe("עצי AVL"); expect(go("המסלול")).toEqual(["גרפים"]); expect(go("סיבו")).toEqual(["עצי AVL"]); expect(go("avl מסלולים")).toEqual([]); expect(go("")).toHaveLength(4); });
  it("course material: other names, wrong keyboard, headings first", () => {
    const ch = chunkPages([{ n: 1, text: "הערימה מוזכרת כאן פעם אחת בתוך פסקה על מיון" }, { n: 2, text: "# ערימה\nמבנה עם שורש מקסימלי בתוך פסקה" }, { n: 3, text: "מבוא לאלגברה לינארית ומטריצות" }], { docId: "d", courseId: "c", docTitle: "t" });
    expect(search(ch, "ערימה")[0].chunk.page).toBe(2); expect(search(ch, "linear algebra")[0].chunk.page).toBe(3); expect(search(ch, "grhnv")[0].chunk.page).toBe(2);
  });
});
describe("suggested links between notes", () => {
  const note = (id: string, title: string, body: string) => ({ id, title, body, tags: [] as string[] });
  const a = note("a", "עצי AVL", "עץ חיפוש בינארי מאוזן. אחרי הכנסה בודקים גורם איזון ומבצעים סיבוב ימינה או שמאלה."), b = note("b", "איזון עצים", "סיבוב ימינה וסיבוב שמאלה שומרים על איזון של עץ חיפוש בינארי אחרי הכנסה ומחיקה."), c = note("c", "מיון מהיר", "בוחרים ציר, מחלקים את המערך לקטנים וגדולים ממנו וממיינים כל חלק ברקורסיה.");
  it("links what is alike, not the rest, and not what is linked already", () => {
    expect(alike([a, b, c], []).map((e) => [e.a, e.b])).toEqual([["n:a", "n:b"]]);
    const linked = [{ ...a, body: `${a.body} [[איזון עצים]]` }, b, c]; expect(alike(linked, conceptGraph(linked).edges)).toEqual([]);
  });
});
it("a link the student said is not a recording stays out", () => {
  const s = [{ name: "הקלטות", modules: [{ id: 1, name: "הרצאה 1", modname: "url", url: "https://m/1", files: [{ fileurl: "https://x.ac.il/1" }] }] }];
  expect(findRecordings(s)).toHaveLength(1); setLearned({ hosts: [], links: [], not: ["https://x.ac.il/1"] }); expect(findRecordings(s)).toEqual([]); setLearned({ hosts: [], links: [] });
});
