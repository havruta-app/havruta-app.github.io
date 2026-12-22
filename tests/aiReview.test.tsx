// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

const llm = vi.hoisted(() => ({ key: true as boolean, settings: { provider: "anthropic", model: "claude-x" }, reply: "" as string | Error, sent: [] as unknown[] }));
const files = vi.hoisted(() => ({ map: {} as Record<string, Uint8Array | Error> }));
vi.mock("../src/llm/client", async (orig) => ({
  ...(await orig<object>()),
  getLlmSettings: async () => llm.settings,
  estimateChatCost: async () => ({ input: 1200, usd: 0.02, known: true }),
  streamChat: async (o: { onText: (s: string) => void }) => { llm.sent.push(o); if (llm.reply instanceof Error) throw llm.reply; o.onText(llm.reply.slice(0, 10)); o.onText(llm.reply.slice(10)); return { costUsd: 0.01 }; },
}));
vi.mock("../src/crypto/vault", () => ({ vault: { get: async () => (llm.key ? "k" : null), isUnlocked: () => true, subscribe: () => () => {} } }));
vi.mock("../src/staff/openFile", () => ({ openFile: async (f: { url: string }) => { const b = files.map[f.url]; if (!b || b instanceof Error) throw b ?? new Error("404"); return { bytes: b, type: "", via: "direct" }; } }));
// pdf.js is replaced by pages of plain text: "" is a scanned page.
const pdfPages = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock("../src/study/pdfjs", () => ({ openPdf: async () => ({ destroy() {}, promise: Promise.resolve({ numPages: pdfPages.list.length, getPage: async (n: number) => ({
  getTextContent: async () => ({ items: [{ str: pdfPages.list[n - 1] }] }), getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve() }) }) }) }) }));

import i18n from "../src/i18n";
import { AiReview } from "../src/components/AiReview";
import { askReview, blocked, buildPrompt, gather, isScan, parseReview, problemOf, reviewLang, seesPictures, MAX_SHOTS, MAX_TEXT, ReviewError, type Material } from "../src/staff/aiReview";
import { endGrading, reviews } from "../src/staff/session";
import { DEFAULT_RUBRIC } from "../src/staff/workspace";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const LONG = "The loop visits every item exactly once, so the running time is linear in n.";
const GOOD = JSON.stringify({ summary: "Solid.", strengths: [{ page: 1, text: "Clear proof" }], issues: [{ page: 2, quote: "i <= n", text: "Off by one", points: 2 }], feedback: "Check the loop bound." });
const rubric = DEFAULT_RUBRIC;
const signal = () => new AbortController().signal;
const read = (o: Partial<Parameters<typeof gather>[0]> = {}) => gather({ files: [], pictures: true, clean: (s) => s, signal: signal(), ...o });
beforeEach(() => { HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,AAAA"; });
afterEach(() => { llm.key = true; llm.reply = GOOD; llm.sent = []; files.map = {}; pdfPages.list = []; endGrading(); });

describe("reading a submission", () => {
  it("labels a PDF page by page, and takes a picture of pages without text", async () => {
    files.map.a = strToU8("%PDF-1.4"); pdfPages.list = [LONG, "", "12", LONG];
    const m = await read({ files: [{ name: "hw.pdf", url: "a" }] });
    expect(m.parts.map((p) => p.label)).toEqual(["Page 1", "Page 4"]);
    expect(m.shots.map((s) => s.label)).toEqual(["Page 2", "Page 3"]);
    expect(m.shots[0].file).toMatchObject({ mime: "image/jpeg", data: "AAAA" });
    expect([m.pages, m.scanned]).toEqual([4, 2]);
    const { prompt } = buildPrompt(m, rubric, { course: "CS", lang: "en" });
    expect(prompt).toContain("[Page 1]\nThe loop"); expect(prompt).toContain("[Page 2], [Page 3]");
  });
  it("a text-only model gets no pictures, and says so when nothing else is left", async () => {
    files.map.a = strToU8("%PDF-1.4"); pdfPages.list = ["", ""];
    const m = await read({ files: [{ name: "scan.pdf", url: "a" }], pictures: false });
    expect(m.shots).toEqual([]); expect(blocked(m, false)).toBe("textOnly"); expect(blocked(await read(), true)).toBe("empty");
    expect(seesPictures({ provider: "openai", model: "gpt-3.5-turbo" })).toBe(false); expect(seesPictures({ provider: "anthropic", model: "claude-opus-5-5" })).toBe(true);
    expect([isScan("Name: Dana"), isScan(LONG)]).toEqual([true, false]);
  });
  it("caps pictures and text, opens zips, and names what it couldn't read", async () => {
    files.map.a = strToU8("%PDF-1.4"); pdfPages.list = Array(MAX_SHOTS + 4).fill("");
    files.map.z = zipSync({ "main.py": strToU8("print(1)"), "x.exe": new Uint8Array([77, 90, 0, 0, 1]) }); files.map.t = strToU8("a".repeat(MAX_TEXT + 50));
    const m = await read({ files: [{ name: "s.pdf", url: "a" }, { name: "code.zip", url: "z" }, { name: "long.txt", url: "t" }, { name: "gone.txt", url: "none" }] });
    expect(m.shots).toHaveLength(MAX_SHOTS); expect(m.scanned).toBe(MAX_SHOTS + 4);
    expect(m.parts.some((p) => p.label.includes("main.py") && p.text === "print(1)")).toBe(true);
    expect(m.parts.reduce((n, p) => n + p.text.length, 0)).toBeLessThanOrEqual(MAX_TEXT); expect(m.cut).toBe(true);
    expect(m.unread.join()).toMatch(/x\.exe.*gone\.txt/);
  });
  it("removes names from the text and from file names", async () => {
    files.map.a = strToU8("by Dana Levi");
    const m = await read({ files: [{ name: "Dana Levi.txt", url: "a" }], clean: (s) => s.replaceAll("Dana Levi", "[name]") });
    expect(JSON.stringify(m.parts)).not.toContain("Dana");
  });
});

describe("the answer", () => {
  it("reads JSON, also inside a code fence, and drops nonsense", () => {
    expect(parseReview("```json\n" + GOOD + "\n```")).toMatchObject({ summary: "Solid.", issues: [{ page: 2, points: 2, quote: "i <= n" }] });
    expect(parseReview('{"issues":[{"text":"x","page":"two","points":900},{"page":1},"plain"]}')?.issues).toEqual([{ text: "x" }, { text: "plain" }]);
    expect(parseReview("Nice work overall.")?.feedback).toBe("Nice work overall.");
    expect(parseReview('{"summary":"ok","feedback":"Go over page 2","issues":[{"te')).toMatchObject({ summary: "ok", feedback: "Go over page 2" });
    expect([parseReview(""), parseReview("{}"), parseReview('{"summ')]).toEqual([null, null, null]);
  });
  it("gives one plain reason for every failure", async () => {
    const p = (m: string, code?: string) => problemOf(Object.assign(new Error(m), { code })).problem;
    expect([p("x", "NO_KEY"), p("x", "BUDGET"), p("401 invalid x-api-key"), p("429 rate limit"), p("prompt is too long"), p("Failed to fetch"), p("boom")]).toEqual(["noKey", "budget", "badKey", "limit", "tooLong", "network", "api"]);
    llm.reply = "";
    await expect(askReview({ parts: [], shots: [], pages: 0, scanned: 0, unread: [], cut: false } as Material, rubric, { course: "c", lang: "en", signal: signal() })).rejects.toBeInstanceOf(ReviewError);
  });
  it("answers in the course's language", () => {
    expect([reviewLang("אלגוריתמים", "", "en"), reviewLang("Algorithms", LONG, "he"), reviewLang("CS1", "", "he")]).toEqual(["he", "en", "he"]);
  });
});

describe("the card", () => {
  let root: Root, el: HTMLElement;
  const show = async (p: Partial<Parameters<typeof AiReview>[0]> = {}) => {
    await i18n.changeLanguage("en");
    el = document.createElement("div"); document.body.append(el); root = createRoot(el);
    const onInsert = vi.fn();
    await act(async () => { root.render(<AiReview id="a:1" course="CS" text={LONG} files={[]} rubric={rubric} names={[]} onInsert={onInsert} onPin={() => {}} {...p} />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    return onInsert;
  };
  const press = async (name: string) => { const b = [...el.querySelectorAll("button")].find((x) => x.textContent?.trim() === name); if (!b) throw new Error(`no button ${name}: ${el.textContent}`); await act(async () => { b.click(); await new Promise((r) => setTimeout(r, 40)); }); };
  afterEach(async () => { await act(async () => root.unmount()); el.remove(); });

  it("without a key: says so, links to the settings and never asks", async () => {
    llm.key = false; await show();
    expect(el.textContent).toContain("Suggestions need your own AI key."); expect(el.querySelector('a[href="#/settings"]')).toBeTruthy();
    expect(el.querySelector("button")).toBeNull(); expect(llm.sent).toHaveLength(0);
  });
  it("shows what will be sent and the price, then the review; inserts the feedback", async () => {
    const onInsert = await show(); await press("Get suggestions");
    expect(el.textContent).toContain("1,200 tokens"); expect(llm.sent).toHaveLength(0);
    await press("Send and get suggestions");
    expect(el.textContent).toContain("Off by one"); expect(el.textContent).toContain("p. 2");
    await press("Insert into Feedback"); expect(onInsert).toHaveBeenCalledWith("Check the loop bound.");
    expect(reviews.get("a:1")?.summary).toBe("Solid.");
  });
  it("an attached file is enough: the button isn't blocked by missing online text", async () => {
    files.map.a = strToU8("%PDF-1.4"); pdfPages.list = [LONG];
    await show({ text: "", files: [{ name: "hw.pdf", url: "a" }] }); await press("Get suggestions"); await press("Send and get suggestions");
    expect((llm.sent[0] as { turns: { text: string }[] }).turns[0].text).toContain("[Page 1]");
  });
  it("a failure is explained and can be tried again", async () => {
    await show(); await press("Get suggestions");
    llm.reply = new Error("429 rate limit"); await press("Send and get suggestions");
    expect(el.textContent).toContain("Try again in a minute");
    llm.reply = GOOD; await press("Try again"); expect(el.textContent).toContain("Off by one");
  });
  it("a scan with a text-only model: says why", async () => {
    llm.settings = { provider: "openai", model: "gpt-3.5-turbo" };
    files.map.a = strToU8("%PDF-1.4"); pdfPages.list = [""];
    await show({ text: "", files: [{ name: "scan.pdf", url: "a" }] }); await press("Get suggestions");
    expect(el.textContent).toContain("reads text only"); expect(llm.sent).toHaveLength(0);
    llm.settings = { provider: "anthropic", model: "claude-x" };
  });
});
