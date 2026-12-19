import { describe, expect, it } from "vitest";
import { KB } from "../src/help/kb";
import { HelpIndex, lev, normalize, variants } from "../src/help/search";

const he = new HelpIndex(KB, "he"), en = new HelpIndex(KB, "en");
const top = (ix: HelpIndex, q: string) => ix.search(q).hits[0]?.a.id;

describe("help search", () => {
  it("normalises final letters and niqqud", () => {
    expect(normalize("שָׁלוֹם")).toBe("שלומ");
    expect(normalize("ציונים!")).toBe("ציונימ");
  });
  it("takes Hebrew prefixes off longer words only", () => {
    expect(variants("והציונים")).toContain("ציונים");
    expect(variants("בקבוצה")).toContain("קבוצה");
    expect(variants("של")).toEqual(["של"]);
  });
  it("edit distance", () => {
    expect(lev("קבוצה", "קבוצת")).toBe(1);
    expect(lev("abc", "xyz", 1)).toBe(2);
  });
  it("finds the right article in Hebrew, with prefixes and slang", () => {
    expect(top(he, "איך מתחברים למודל")).toBe("connect");
    expect(top(he, "שכחתי את הקוד")).toBe("pin");
    expect(top(he, "איך אני מסתיר קורס")).toBe("hide-course");
    expect(top(he, "איפה ההקלטות של ההרצאה")).toBe("recordings");
    expect(top(he, "מבחנים משנים קודמות")).toBe("exams");
    expect(top(he, "לחבר את הטלפון")).toBe("phone");
  });
  it("survives a typo", () => {
    expect(top(he, "כרטיסות")).toBe("cards");
    expect(top(en, "flashcrads")).toBe("cards");
  });
  it("English and synonyms", () => {
    expect(top(en, "how do I mute someone")).toBe("mute");
    expect(top(en, "backup to google drive")).toBe("backup");
    expect(top(en, "whatsapp")).toBe("share");
  });
  it("confidence tiers and the contact intent", () => {
    expect(he.search("שכחתי את הקוד האישי").tier).toBe("high");
    expect(he.search("בננה סגולה").tier).toBe("low");
    expect(he.search("כרטיסות").tier).toBe("medium");
    expect(he.search("יש לי באג").contact).toBe(true);
    expect(en.search("report a bug").contact).toBe(true);
  });
  it("every article has text in both languages and a known route", () => {
    for (const a of KB) {
      for (const L of [a.he, a.en]) { expect(L.t).toBeTruthy(); expect(L.s.split(" | ").length).toBeGreaterThan(0); }
      if (a.route) expect(a.route).toMatch(/^#\//);
    }
    expect(new Set(KB.map((a) => a.id)).size).toBe(KB.length);
    expect(KB.length).toBeGreaterThanOrEqual(35);
  });
});
