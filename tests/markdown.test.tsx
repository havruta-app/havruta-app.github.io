import { describe, expect, it, vi } from "vitest";
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
import { renderToStaticMarkup } from "react-dom/server";
import katex from "katex";
import { Markdown, safeHref, texDelims } from "../src/components/Markdown";

const html = (s: string) => renderToStaticMarkup(<Markdown text={s} />);

describe("Markdown: safety", () => {
  it("never turns raw HTML into markup", () => {
    const out = html('<script>alert(1)</script> <img src=x onerror="alert(1)"> <iframe src="https://x"></iframe>');
    expect(out).not.toMatch(/<script|<img|<iframe/);
    expect(out).toContain("&lt;script&gt;");
  });
  it("only http(s) links become links, with rel ugc", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,<b>x</b>")).toBeNull();
    const out = html("[a](javascript:alert(1)) [b](https://example.com/x)");
    expect(out).not.toContain('href="javascript');
    expect(out).toContain('href="https://example.com/x"');
    expect(out).toContain('rel="noopener noreferrer ugc"');
  });
  it("KaTeX with trust off refuses \\href and \\html commands", () => {
    const out = katex.renderToString("\\href{javascript:alert(1)}{x}\\htmlId{a}{b}", { throwOnError: false, trust: false });
    expect(out).not.toMatch(/href=/);
    expect(out).toContain("color:#cc0000"); // shown as an error, not run
    expect(out).not.toContain('id="a"');
  });
});

describe("Markdown: math, code and right-to-left", () => {
  it("finds inline and display math, and leaves prices alone", () => {
    const out = html("סיבוכיות $O((V+E)\\log V)$ בדיוק\n\n$$\\sum_{i=1}^n i$$\n\nעלה $5 ועוד $10");
    expect(out).toContain("$O((V+E)\\log V)$"); // source shown until KaTeX loads
    expect(out).toContain("$$\\sum_{i=1}^n i$$");
    expect(out).toContain("עלה $5 ועוד $10");
  });
  it("isolates code and math left-to-right inside Hebrew", () => {
    const out = html("ההפרש הוא `a-b` וגם $x^2$");
    expect(out.match(/dir="ltr" style="unicode-bidi:isolate"/g)?.length).toBe(2);
  });
  it("code blocks keep their text, show the language and a copy button", () => {
    const out = html("```python\nprint('<b>')\n```");
    expect(out).toContain("python");
    expect(out.replace(/<\/?span[^>]*>/g, "")).toContain("print(&#x27;&lt;b&gt;&#x27;)"); // colours are spans around the same text
    expect(out).toContain("md.copy");
  });
  it("understands \\( \\) and \\[ \\], but not inside code", () => {
    expect(texDelims("a \\(x^2\\) b")).toBe("a $x^2$ b");
    expect(texDelims("\\[\nx+y\n\\]").trim()).toBe("$$x+y$$");
    expect(texDelims("`\\(x\\)` and ```\n\\[z\\]\n```")).toBe("`\\(x\\)` and ```\n\\[z\\]\n```");
  });
  it("answers cannot run anything", () => {
    const out = html("[a](javascript:alert(1)) ![x](javascript:alert(2)) <img src=x onerror=alert(1)> <svg onload=alert(1)>\n[b](data:text/html,x)");
    expect(out).not.toMatch(/href="(javascript|data):|<img|<svg|src="javascript/i);
  });
});
