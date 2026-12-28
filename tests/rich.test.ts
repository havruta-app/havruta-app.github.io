// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { blockMd, htmlToMd, noHandlers, toDom, toMd } from "../src/components/notes/rich";

const page = (md: string) => { const r = document.createElement("div"); r.append(...toDom(md)); return r; };
/** Written from the page alone, as if every block had been touched. */
const anew = (md: string) => [...page(md).children].map(blockMd).join("\n\n");

const NOTE = `# סיכום הרצאה 4

טקסט עם **מודגש**, *נטוי*, \`O(n log n)\` ו-$\\log_2 n$, וגם [[דייקסטרה]].
שורה שנייה עם [קישור](https://example.com/a?b=1) ו-==סימון== ו-<u>קו</u>.


* אחת
* שתיים
    * בפנים
1) ראשון
2) שני

- [ ] לקרוא
- [x] לפתור

> [!note] חשוב
> שורה
>
> - פריט
> ציטוט

> [!toggle]- שאלה?
> תשובה

| א | ב |
|:--|--:|
| 1 | $a\\|b$ |

\`\`\`python
def f(x):

    return x
\`\`\`
$$
\\int_0^1 x\\,dx
$$
$$a+b$$
---
סוף \\*לא נטוי\\* ו-[1]  
`;

describe("a note on the page and back", () => {
  it("a note nobody touched comes back letter for letter", () => {
    for (const md of [NOTE, "", "\n\nא\n\n\n", "a\n# b\n- c\nd\n", "```\nnever closed", "$$\nnever closed", "| a |\ntext", "> \n> x", "---", "1. a\n   - b\n   - c\n2. d", "  spaced  \n\ttab"]) expect(toMd(page(md)), JSON.stringify(md)).toBe(md);
  });
  it("only the block that changed is written anew", () => {
    const r = page(NOTE); r.querySelector("h1")!.textContent = "כותרת חדשה";
    expect(toMd(r)).toBe(NOTE.replace("# סיכום הרצאה 4", "# כותרת חדשה"));
    const li = r.querySelectorAll("li[data-k=todo]")[0] as HTMLElement; li.dataset.c = "1";
    expect(toMd(r)).toContain("- [x] לקרוא\n- [x] לפתור"); expect(toMd(r)).toContain("* אחת\n* שתיים\n    * בפנים");
  });
  it("what is written anew reads the same", () => {
    for (const md of ["**a** *b* `c` $d$ [[e]] ==f== <u>g</u>", "- a\n  - b\n- c", "1. a\n2. b", "- [x] done\n- [ ] not", "> [!note] t\n> a\n>\n> b", "| a | b |\n| --- | --- |\n| 1 | 2 |", "```js\nlet a = 1;\n```", "a\nb", "## h **x**"]) { expect(anew(md)).toBe(md); }
    expect(anew("* a\n    * b")).toBe("* a\n  * b");
  });
  it("marks inside marks survive", () => {
    for (const md of ["__a *b* c__", "*a __b__ c*"]) expect(anew(md)).toBe(md);
    const p = page("x"); p.innerHTML = ""; const el = document.createElement("p"); el.innerHTML = "a<strong> b </strong>c"; p.append(el); expect(toMd(p)).toBe("a **b** c");
  });
  it("code and comparisons are not taken for a mark", () => { expect(page("x==1&&y==2").querySelector("mark")).toBeNull(); expect(page("a == b == c").querySelector("mark")).toBeNull(); });
  it("text never becomes markup, and only web links are links", () => {
    const r = page("<img src=x onerror=alert(1)> [a](javascript:alert(1)) <script>x</script>");
    expect(r.querySelector("img,script,a")).toBeNull(); expect(toMd(r)).toContain("<img src=x");
  });
  it("two paragraphs stay two when what was between them is gone", () => {
    const r = page("a\n- x\nb"); r.querySelector("ul")!.remove(); expect(toMd(r)).toBe("a\n\nb");
    const q = page("a\n# x\nb"), h = q.querySelector("h1")!, p = document.createElement("p"); p.textContent = "x"; h.replaceWith(p); expect(toMd(q)).toBe("a\n\nx\n\nb");
  });
});
describe("pasting from elsewhere", () => {
  it("keeps the shape and drops everything else", () => {
    expect(htmlToMd('<b style="font-weight:normal"><h2>כותרת</h2><p>טקסט <span style="font-weight:700">חזק</span> <a href="https://a.b/">קישור</a><script>x()</script></p><ul><li>א<ul><li>ב</li></ul></li></ul></b>')).toBe("## כותרת\n\nטקסט **חזק** [קישור](https://a.b/)\n\n- א\n  - ב");
    expect(htmlToMd('<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2|3</td></tr></table><pre>x\n y</pre>')).toBe("| a | b |\n| --- | --- |\n| 1 | 2\\|3 |\n\n```\nx\n y\n```");
    expect(htmlToMd('<p onclick="x()">a <a href="javascript:x()">b</a><img src=x onerror=y></p>')).toBe("a b");
  });
});
describe("the demo's notes", () => {
  it("are translated in full, link to each other, and survive the page", async () => {
    const { demoNotes } = await import("../src/demo/notes"), { linksTo } = await import("../src/notes/tree");
    for (const he of [true, false]) {
      const all = demoNotes(he, (n) => `c${n}`, 1e12);
      for (const n of all) { expect(toMd(page(n.body))).toBe(n.body); const same = (x: string) => x.replace(/\$\$\n?/g, "$$").replace(/\n\s*\n/g, "\n").replace(/\n\$/g, "$"); expect(same(anew(n.body))).toBe(same(n.body)); if (!he) expect(n.title + n.body).not.toMatch(/[\u0590-\u05ff]/); }
      expect(linksTo(all, all[0]).map((x) => x.id)).toEqual(["demo-note-2", "demo-note-lec5", "demo-note-general"]);
    }
  });
});

describe("handlers in a pasted page", () => {
  it("are taken out, and nothing that only looks like one", () => {
    expect(noHandlers('<p onclick="x()">א</p><img src=x onerror=alert(1) alt="a > b"/><a href="/x" ONMOUSEOVER=\'y\'>on = 1</a>')).toBe('<p>א</p><img src=x alt="a > b"/><a href="/x">on = 1</a>');
    const same = '<p title=" onclick=1 " data-on="2">if a < b onclick</p><pre>&lt;p onclick="x"&gt;</pre>';
    expect(noHandlers(same)).toBe(same);
    expect(noHandlers('<META charset=x><base href="https://a.b/"><p>א</p>')).toBe('<wbr charset=x><wbr href="https://a.b/"><p>א</p>'); expect(htmlToMd('<base href="https://a.b/"><p>א</p>')).toBe("א");
  });
  it("a very long page, also a broken one, takes no time", () => {
    const t = performance.now(); noHandlers('<a b="'.repeat(40_000)); noHandlers("<p ".repeat(80_000)); noHandlers(`<p ${"on ".repeat(80_000)}`);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
