import { describe, expect, it } from "vitest";
import { strToU8, zipSync, type Zippable } from "fflate";
import { cleanName, convert, LIMITS, readExport, toNotes } from "../src/notes/notionImport";

const A = "0123456789abcdef0123456789abcdef", B = "fedcba9876543210fedcba9876543210";
const file = (name: string, data: Uint8Array | string) => { const b = typeof data === "string" ? strToU8(data) : data; return { name, size: b.length, bytes: async () => b }; };
const zip = (z: Zippable) => zipSync(z, { level: 6 });
const opt = { existing: [], untitled: "פתק חדש", picture: "תמונה" };

describe("Notion import: names", () => {
  it("drops Notion's ids, in plain and URL-encoded names", () => {
    expect(cleanName(`Week 1 ${A}.md`)).toBe("Week 1");
    expect(cleanName(`${encodeURIComponent("סיכום הרצאה 3")}%20${A}.md`)).toBe("סיכום הרצאה 3");
    expect(cleanName(`Tasks ${A}_all.csv`)).toBe("Tasks_all");
    expect(cleanName("100% ready.md")).toBe("100% ready");
  });
});

describe("Notion import: archives", () => {
  it("opens an archive inside an archive and reads the pages in it", async () => {
    const inner = zip({ [`אלגוריתמים ${A}/שבוע 1 ${B}.md`]: strToU8("# שבוע 1\n\nשלום"), [`Tasks ${A}.csv`]: strToU8("a,b"), "pic.png": strToU8("x"), "__MACOSX/._a.md": strToU8("junk") });
    const r = await readExport([file(`Export-${A}.zip`, zip({ "Export-1-Part-1.zip": inner }))]);
    expect(r.pages.map((p) => [p.title, p.parent, p.body])).toEqual([["שבוע 1", "אלגוריתמים", "שלום"]]);
    expect([r.tables, r.others]).toEqual([1, 1]);
  });
  it("stops at archives that unpack to too much, too many files, or too deep", async () => {
    const big = zip({ "a.md": new Uint8Array(LIMITS.page + 1) });
    await expect(readExport([file("x.zip", big)])).rejects.toMatchObject({ code: "tooBig" });
    const lots = zip(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i}.md`, new Uint8Array(1000)])));
    await expect(readExport([file("x.zip", lots)], { ...LIMITS, text: 20_000 })).rejects.toMatchObject({ code: "tooBig" });
    await expect(readExport([file("x.zip", lots)], { ...LIMITS, entries: 20 })).rejects.toMatchObject({ code: "tooMany" });
    let nest = zip({ "a.md": strToU8("# a") });
    for (let i = 0; i < 4; i++) nest = zip({ "n.zip": nest });
    await expect(readExport([file("x.zip", nest)])).rejects.toMatchObject({ code: "tooBig" });
    await expect(readExport([file("x.zip", strToU8("not a zip"))])).rejects.toMatchObject({ code: "bad" });
    await expect(readExport([file("a.csv", "x")])).rejects.toMatchObject({ code: "empty" });
  });
});

describe("Notion import: text", () => {
  it("turns toggles and callouts into quotes, with nothing left of the HTML", () => {
    const out = convert(`<details>\n<summary>מהו **עץ**?</summary>\n\nגרף קשיר\n\n- ללא מעגלים\n\n</details>\n\n<aside>\n💡 חשוב למבחן\n\n</aside>\nסוף`);
    expect(out).toBe("> [!toggle]- מהו **עץ**?\n> גרף קשיר\n>\n> - ללא מעגלים\n\n> [!note]\n> חשוב למבחן\n\nסוף");
    const nested = convert("<details><summary>A</summary>x<details><summary>B</summary>y</details></details>");
    expect(nested).toContain("> > [!toggle]- B\n> > y");
  });
  it("leaves no markup, however it is written", () => {
    for (const x of ["<script>alert(1)</script>ok", "<scr<b>ipt>alert(1)</scr</b>ipt>ok", "<img src=x onerror=alert(1)>ok", "<svg/onload=alert(1)>ok", "<iframe src='javascript:1'></iframe>ok", "<a href=\"javascript:alert(1)\">ok</a>", "<div style=\"x\n\" onclick='y>z'>ok</div>", "<details open><summary><img src=x onerror=1></summary>ok"]) {
      const out = convert(x);
      expect(out, x).not.toMatch(/<\/?[a-z]/i); expect(out, x).not.toMatch(/javascript:/i); expect(out, x).toContain("ok");
    }
    expect(convert("אם a < b וגם c > d")).toBe("אם a < b וגם c > d");
  });
  it("keeps formulas and code exactly, and tables and checklists", () => {
    const src = "נוסחה $a_1<b*c$ וגם $`x^2`$\n\n$$\n\\sum_{i=1}^{n} <x>\n$$\n\n```cpp\nstd::vector<b> v; // [a](b.md)\n```\n\n| a | b |\n| --- | --- |\n| 1 | $x$ |\n\n- [ ] לקרוא\n- [x] לפתור\n    - `<b>`";
    const out = convert(src);
    for (const x of ["$a_1<b*c$", "$x^2$", "$$\n\\sum_{i=1}^{n} <x>\n$$", "std::vector<b> v; // [a](b.md)", "| 1 | $x$ |", "- [ ] לקרוא", "- [x] לפתור", "`<b>`"]) expect(out).toContain(x);
    expect(convert("- x\n    ```py\n    if a:\n        b\n    ```")).toContain("```py\nif a:\n    b\n```");
    expect(convert("<details><summary>S</summary>\n\n$$\na\nb\n$$\n\n</details>")).toContain("> $$\n> a\n> b\n> $$");
  });
  it("links pages to each other as [[notes]], and cleans links that lead nowhere", async () => {
    const he = "עצי חיפוש";
    const r = await readExport([file("e.zip", zip({
      [`Main ${A}.md`]: strToU8(`# Main\n\nראו [${he}](Main%20${A}/${encodeURIComponent(he)}%20${B}.md) ו-[web](https://example.com/a) ו-[missing](Other%20${A.slice(0, 31)}0.md)\n![Untitled](Main/Untitled.png) [פתוח](https://www.notion.so/x-${B}?pvs=4)`),
      [`Main ${A}/${he} ${B}.md`]: strToU8(`# ${he}\n\nחזרה ל-[Main](../Main%20${A}.md)`),
    }))]);
    const notes = toNotes(r.pages, { ...opt, existing: ["main"] });
    const main = notes.find((n) => n.title === "Main (2)")!, sub = notes.find((n) => n.title === he)!;
    expect(main.body).toBe(`ראו [[${he}]] ו-[web](https://example.com/a) ו-missing\n*(תמונה)* [[${he}]]`);
    expect(sub.body).toBe("חזרה ל-[[Main (2)]]"); expect(sub.unit).toBe("Main");
  });
  it("stays quick on hostile text", () => {
    const t = performance.now();
    for (const x of ["<details>".repeat(20_000), "[".repeat(50_000), "<div ".repeat(20_000), "$".repeat(50_001), "```\n".repeat(20_001), "<a href=\"".repeat(10_000), "![](".repeat(20_000)]) convert(x);
    expect(performance.now() - t).toBeLessThan(6000);
  });
});

describe("found by the hostile review", () => {
  const one = (text: string, name = "a.md") => readExport([{ name, size: text.length, bytes: async () => new TextEncoder().encode(text) }]);
  it("sums that look like tags stay, tags go", () => {
    expect(convert("if a <b and c> d then x<p or q >r")).toBe("if a <b and c> d then x<p or q >r");
    expect(convert('<b class="x">גדול</b> <p>שלום</p> <span style="a>b">c</span> <input type=checkbox checked> <script src=x>alert(1)</script>')).not.toMatch(/<|alert/);
  });
  it("escapes keep their meaning", () => {
    expect(convert("\\_\\_init\\_\\_ my\\_var a\\*b\\*c 2 \\* 3")).toBe("\\_\\_init\\_\\_ my_var a\\*b\\*c 2 * 3");
    expect(convert("1\\. לא רשימה\n\n| a \\| b | c |\n| --- | --- |")).toBe("1\\. לא רשימה\n\n| a \\| b | c |\n| --- | --- |");
  });
  it("code in a plain quote, link words, letters that grow in lower case", () => {
    expect(convert("> ```js\n> if (a > b) {\n> }\n> ```\n> סוף")).toBe("> ```js\n> if (a > b) {\n> }\n> ```\n> סוף");
    expect(convert("[כתבו לי](mailto:a@b.c) P[X](t)")).toBe("כתבו לי (a@b.c) P[X](t)");
    expect(convert('İİİİİİ<a href="https://x.org/">שלום</a>')).toBe("İİİİİİ[שלום](https://x.org/)");
  });
  it("a long heading is kept whole, equal names stay apart", async () => {
    const long = "כותרת ארוכה ".repeat(12).trim();
    const p = (await one(`# ${long}\n\nטקסט`)).pages[0];
    expect(p.title.length).toBeLessThanOrEqual(80); expect(p.body).toContain(long);
    const f = { name: "a.md", size: 1, bytes: async () => new TextEncoder().encode("x") };
    expect(new Set((await readExport([f, f])).pages.map((x) => x.path)).size).toBe(2);
  });
  it("stays quick", async () => {
    const t = Date.now();
    for (const x of ["```a\n".repeat(60_000), "<hr ".repeat(60_000), `a${" ".repeat(200_000)}b`, "<b ".repeat(60_000), "<p a=".repeat(60_000)]) { const p = (await one(x)).pages[0]; convert(p.body); }
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
