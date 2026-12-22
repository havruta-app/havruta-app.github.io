// @vitest-environment happy-dom
/**
 * Adversarial input: share links, Moodle HTML, Markdown/KaTeX and CSV export.
 * Everything here must end in a calm error or inert text, never in markup, a hang or a crash.
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
import { renderToStaticMarkup } from "react-dom/server";
import { b64url, decodeItem, encodeItem } from "../src/share/codec";
import { LIMITS, validateShared } from "../src/share/payload";
import { SafeHtml } from "../src/components/SafeHtml";
import { Markdown } from "../src/components/Markdown";
import { safeHref } from "../src/lib/safe";
import { csvCell, parseCsv, toCsv, BOM } from "../src/lib/csv";

const deflate = async (bytes: Uint8Array) => new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
const rejectCode = async (p: string) => { try { await decodeItem(p); return "OK"; } catch (e) { return (e as Error).message; } };

describe("share links: malformed input", () => {
  it("rejects bad base64url, unknown prefixes and empty input", async () => {
    for (const p of ["", " ", "z", "z!!!!", "j@@@", "x" + "A".repeat(20), "z%2F%2F", "z====", "j\u0000"]) {
      expect(await rejectCode(p), JSON.stringify(p)).not.toBe("OK");
    }
  });
  it("rejects a truncated deflate stream", async () => {
    const ok = await encodeItem({ v: 1, t: "deck", title: "x", cards: [{ f: "a".repeat(500), b: "b".repeat(500) }] });
    const body = ok.slice(1);
    // Cut on a 4-character boundary: valid base64, truncated stream.
    expect(await rejectCode("z" + body.slice(0, Math.floor(body.length / 8) * 4))).toBe("BAD_DATA");
    // Cut anywhere (as a chat app might): invalid base64 length.
    expect(await rejectCode("z" + body.slice(0, Math.floor(body.length / 8) * 4 + 1))).toBe("BAD_CHARS");
  });
  it("stops a decompression bomb at the size cap without reading it all", async () => {
    const huge = new Uint8Array(40 * 1024 * 1024).fill(0x20); // 40 MB of spaces → a few KB compressed
    const bomb = "z" + b64url.encode(await deflate(huge));
    expect(bomb.length).toBeLessThan(LIMITS.maxEncodedChars);
    const t0 = Date.now();
    expect(await rejectCode(bomb)).toBe("TOO_LARGE");
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it("rejects oversized encoded input before decoding", async () => {
    expect(await rejectCode("j" + "A".repeat(LIMITS.maxEncodedChars + 10))).toBe("TOO_LARGE");
  });
  it("rejects invalid UTF-8 and non-JSON", async () => {
    expect(await rejectCode("j" + b64url.encode(new Uint8Array([0xff, 0xfe, 0xfd])))).toBe("BAD_JSON");
    expect(await rejectCode("j" + b64url.encode(new TextEncoder().encode("{not json")))).toBe("BAD_JSON");
  });
  it("prototype pollution keys never reach Object.prototype", async () => {
    const evil = '{"v":1,"t":"deck","title":"x","__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"cards":[{"f":"a","b":"b","__proto__":{"polluted":1}}]}';
    const item = await decodeItem("j" + b64url.encode(new TextEncoder().encode(evil)));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(item).filter((k) => !["cards", "t", "title", "v", "course"].includes(k))).toEqual([]);
    expect(Object.prototype.hasOwnProperty.call(item, "__proto__")).toBe(false);
  });
  it("unknown kinds, versions and wrong field types are refused", () => {
    expect(validateShared({ v: 2, t: "deck", title: "x", cards: [] })).toBeNull();
    expect(validateShared({ v: 1, t: "exe", title: "x" })).toBeNull();
    expect(validateShared({ v: 1, t: "deck", title: "x", cards: "nope" })).toBeNull();
    expect(validateShared(null)).toBeNull();
    expect(validateShared("deck")).toBeNull();
  });
  it("caps counts and string lengths", () => {
    const d = validateShared({ v: 1, t: "deck", title: "t".repeat(10_000), cards: Array.from({ length: 5000 }, () => ({ f: "q", b: "a" })) });
    expect(d && d.t === "deck" && d.cards.length).toBe(LIMITS.cards);
    expect(d!.title.length).toBeLessThanOrEqual(120);
  });
  it("a random byte soup never throws anything but a known error", async () => {
    const known = new Set(["TOO_LARGE", "BAD_CHARS", "BAD_FORMAT", "BAD_JSON", "BAD_ITEM", "BAD_DATA", "NO_DECOMPRESS"]);
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 300; i++) {
      const bytes = Uint8Array.from({ length: Math.floor(rnd() * 200) }, () => Math.floor(rnd() * 256));
      const p = (rnd() < 0.5 ? "z" : "j") + b64url.encode(bytes);
      const code = await rejectCode(p);
      if (code !== "OK") expect(known.has(code), code).toBe(true);
    }
  });
});

const safe = (h: string) => renderToStaticMarkup(<SafeHtml html={h} />);
describe("Moodle HTML (announcements, forums)", () => {
  const vectors = [
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    '<a href=" JaVaScRiPt:alert(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<svg><script>alert(1)</script><a xlink:href="javascript:alert(1)">s</a></svg>',
    '<math><mtext><img src=x onerror=alert(1)></mtext></math>',
    '<div style="background:url(javascript:alert(1))" onclick="alert(1)">x</div>',
    '<style>body{display:none}</style><p>visible</p>',
    '<iframe src="https://evil.example"></iframe>',
    '<form action="https://evil.example"><input name=pw></form>',
    '<p onmouseover=alert(1)>hover</p>',
    '<template><img src=x onerror=alert(1)></template>',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
    '<a href="https://ok.example" onclick="alert(1)" style="color:red">ok</a>',
  ];
  it.each(vectors)("stays inert: %s", (v) => {
    const out = safe(v);
    expect(out).not.toMatch(/<(script|img|svg|math|iframe|form|input|style|template)\b/i);
    expect(out).not.toMatch(/\son\w+=/i);
    expect(out).not.toMatch(/javascript:|data:text/i);
    expect(out).not.toMatch(/style=/i);
  });
  it("keeps real links, with a safe rel", () => {
    const out = safe('<a href="https://moodle.example/mod/forum">פורום</a>');
    expect(out).toContain('href="https://moodle.example/mod/forum"');
    expect(out).toContain("noopener");
  });
  it("survives very deep nesting", () => {
    expect(() => safe("<div>".repeat(5000) + "x" + "</div>".repeat(5000))).not.toThrow();
  });
});

describe("links and Markdown", () => {
  it.each(["javascript:alert(1)", " javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd", "#/x\"><img src=x>", "//evil.example"])("safeHref refuses %s", (h) => {
    expect(safeHref(h)).toBeUndefined();
  });
  it("Markdown links with javascript: stay text", () => {
    const out = renderToStaticMarkup(<Markdown text={"[click](javascript:alert(1)) [ok](https://a.example)"} />);
    expect(out).not.toMatch(/href="javascript/i);
    expect(out).toContain('href="https://a.example/"');
  });
  it("Markdown never emits raw HTML", () => {
    const out = renderToStaticMarkup(<Markdown text={'<img src=x onerror=alert(1)> **b** <svg onload=alert(1)>'} />);
    expect(out).not.toMatch(/<img|<svg/i); // shown as escaped text (&lt;img …), never as a tag
    expect(out).toContain("&lt;img");
  });
});

describe("CSV export", () => {
  it.each(["=HYPERLINK(\"http://x\",\"y\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1"])("defuses formula %s", (v) => {
    expect(csvCell(v).replace(/^"/, "")).toMatch(/^'/);
  });
  it("keeps real negative numbers as numbers", () => { expect(csvCell(-5)).toBe("-5"); });
  it("starts with a BOM so Excel reads Hebrew, and round-trips", () => {
    const rows = [["קורס", "ציון"], ["מבני נתונים, חורף", 95], ['ציטוט "כפול"', "=1+1"]];
    const out = toCsv(rows);
    expect(out.startsWith(BOM)).toBe(true);
    const back = parseCsv(out);
    expect(back[1]).toEqual(["מבני נתונים, חורף", "95"]);
    expect(back[2]).toEqual(['ציטוט "כפול"', "=1+1"]);
  });
});
