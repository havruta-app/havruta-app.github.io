import { describe, expect, it } from "vitest";
import { unzipSync, strToU8 } from "fflate";
import { bulkZip, collectFiles, kindOf, LANES, moodleLoader, safePart, squeezes, zipPaths, type BulkFile } from "../src/moodle/bulkDownload";
import { hasFiles, withDownload } from "../src/moodle/fileLinks";
import { BusyError, loadSubmission, SubmissionError } from "../src/staff/submissionLoader";
import type { CourseSection } from "../src/db/db";

const url = (p: string) => `https://moodle.example.ac.il/webservice/pluginfile.php/${p}?forcedownload=1`;
const sections: CourseSection[] = [
  { id: "c:1", courseId: "c", name: 'שבוע 1: "מבוא"', summary: "", modules: [
    { id: 1, name: "הרצאה", modname: "resource", files: [{ filename: "slides.pdf", fileurl: url("1/a/slides.pdf"), size: 100 }] },
    { id: 2, name: "הרצאה ב", modname: "resource", files: [{ filename: "Slides.pdf", fileurl: url("2/a/Slides.pdf") }] },
    { id: 3, name: "קישור", modname: "url", files: [{ filename: "link", fileurl: "https://example.com/x" }] },
    { id: 4, name: "קוד", modname: "folder", files: [{ filename: "a.py", fileurl: url("4/a.py"), filepath: "/week 1/" }, { filename: "a.py", fileurl: url("4/b/a.py"), filepath: "/" }] },
  ] },
  { id: "c:2", courseId: "c", name: "..", summary: "", modules: [{ id: 5, name: "x", modname: "resource", files: [{ filename: "../../etc/pass\u202ewd", fileurl: url("5/p") }] }] },
];
const never = new AbortController().signal;
const body = async (b: Blob) => unzipSync(new Uint8Array(await b.arrayBuffer()));

describe("bulk download", () => {
  it("takes stored files only, and names every path safely and once", () => {
    const files = collectFiles(sections);
    expect(files).toHaveLength(5);
    expect(zipPaths(files, "מד\"ר/2")).toEqual([
      "מד״ר-2/שבוע 1- -מבוא-/slides.pdf", "מד״ר-2/שבוע 1- -מבוא-/Slides (2).pdf",
      "מד״ר-2/שבוע 1- -מבוא-/קוד/week 1/a.py", "מד״ר-2/שבוע 1- -מבוא-/קוד/a.py", "מד״ר-2/file/-..-etc-passwd"]);
    for (const p of zipPaths(files, "..")) expect(p.split("/").some((x) => !x || x === ".." || x === ".")).toBe(false);
    expect(hasFiles(sections)).toBe(true); expect(hasFiles([{ ...sections[0], modules: [sections[0].modules[2]] }])).toBe(false);
  });
  it("cleans names Windows can't hold and keeps the extension of long ones", () => {
    expect(safePart("con.txt")).toBe("_con.txt"); expect(safePart("a. ")).toBe("a"); expect(safePart("  ")).toBe("file");
    const long = safePart(`${"א".repeat(300)}.pdf`); expect(long.endsWith(".pdf")).toBe(true); expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(124);
    expect([kindOf("a.PDF"), kindOf("a.ppt"), kindOf("a.odt"), kindOf("Makefile")]).toEqual(["pdf", "pptx", "docx", "other"]);
  });
  it("never runs more than five at once, goes on after failures and reports them", async () => {
    const files = collectFiles(sections); let now = 0, top = 0; const seen: number[] = [];
    const r = await bulkZip(files, "c", { signal: never, onProgress: (p) => seen.push(p.done), load: async (f) => {
      top = Math.max(top, ++now); await new Promise((ok) => setTimeout(ok, 5)); now--;
      if (f.name === "Slides.pdf") throw new SubmissionError("blocked");
      if (f.section === "..") throw new TypeError("Failed to fetch");
      return strToU8(f.url);
    } });
    expect(top).toBeLessThanOrEqual(LANES); expect(top).toBeGreaterThan(3); expect([...new Set(seen)].filter(Boolean)).toEqual([1, 2, 3, 4, 5]);
    expect(r.failed.map((x) => x.code).sort()).toEqual(["blocked", "network"]);
    const z = await body(r.zip!); expect(Object.keys(z)).toHaveLength(3);
    expect(new TextDecoder().decode(z["c/שבוע 1- -מבוא-/slides.pdf"])).toBe(files[0].url);
  });
  it("cancels, and leaves out what would overflow the ZIP", async () => {
    const files = collectFiles(sections), c = new AbortController();
    await expect(bulkZip(files, "c", { signal: c.signal, load: async () => { c.abort(); return new Uint8Array(1); } })).rejects.toThrow("Aborted");
    const r = await bulkZip(files, "c", { signal: never, limit: 25, load: async () => new Uint8Array(10) });
    expect(r.added).toBe(2); expect(r.failed.every((x) => x.code === "full")).toBe(true);
    expect((await bulkZip(files, "c", { signal: never, load: async () => { throw new Error(); } })).zip).toBeNull();
  });
  const many = (n: number, name = (i: number) => `f${i}.pdf`, size?: number): BulkFile[] => Array.from({ length: n }, (_, i) => ({ url: url(`${i}/x`), name: name(i), section: "s", sectionId: "s", folder: "", kind: "other", ...(size ? { size } : {}) }));
  it("keeps to the limit over many files, and to the memory limit over big ones", async () => {
    let now = 0, top = 0;
    const load = async () => { top = Math.max(top, ++now); await new Promise((ok) => setTimeout(ok, 1)); now--; return new Uint8Array(4); };
    expect((await bulkZip(many(40), "c", { signal: never, load })).added).toBe(40); expect(top).toBe(LANES);
    top = 0; expect((await bulkZip(many(9, undefined, 50 * 1024 * 1024), "c", { signal: never, load })).added).toBe(9); expect(top).toBe(2);
    const order: string[] = [], files = many(8); files[6].size = 900; files[7].size = 50;
    await bulkZip(files, "c", { signal: never, load: async (f) => { order.push(f.name); return new Uint8Array(1); } });
    expect(order.slice(0, 2)).toEqual(["f6.pdf", "f7.pdf"]);
  });
  it("pauses everyone when the site is busy, tries again, and gives up on one file after three times", async () => {
    const tries: Record<string, number> = {}, phases = new Set<string>(); let paused = 0;
    const r = await bulkZip(many(8), "c", { signal: never, pauseMs: 40, onProgress: (p) => phases.add(p.phase), load: async (f) => {
      tries[f.name] = (tries[f.name] ?? 0) + 1;
      if (f.name === "f7.pdf") throw new BusyError(503);
      if (f.name === "f0.pdf" && tries[f.name] === 1) { paused = Date.now(); throw new BusyError(429); }
      if (f.name === "f5.pdf") expect(Date.now() - paused).toBeGreaterThanOrEqual(35);
      return new Uint8Array(1);
    } });
    expect(tries["f0.pdf"]).toBe(2); expect(tries["f7.pdf"]).toBe(3); expect(r.added).toBe(7);
    expect(r.failed.map((x) => [x.file.name, x.code])).toEqual([["f7.pdf", "network"]]); expect([...phases].sort()).toEqual(["load", "pack", "wait"]);
  });
  it("cancels at once, also in the middle of a pause, and stops what is still downloading", async () => {
    const c = new AbortController(); let ended = 0; const t0 = Date.now();
    setTimeout(() => c.abort(), 20);
    await expect(bulkZip(many(9), "c", { signal: c.signal, pauseMs: 60_000, load: (f, s) => new Promise((_, no) => {
      if (f.name === "f0.pdf") return no(new BusyError(429));
      s.addEventListener("abort", () => { ended++; no(new DOMException("Aborted", "AbortError")); });
    }) })).rejects.toThrow("Aborted");
    expect(Date.now() - t0).toBeLessThan(2000); expect(ended).toBe(4);
  });
  it("stores what is already compressed and squeezes only text; both open correctly", async () => {
    for (const n of ["a.pdf", "a.PPTX", "a.docx", "a.xlsx", "a.zip", "a.rar", "a.7z", "a.png", "a.jpeg", "a.webp", "a.mp4", "a.mp3", "a.m4a", "a.webm", "Makefile"]) expect(squeezes(n), n).toBe(false);
    for (const n of ["a.txt", "a.md", "a.csv", "a.html", "a.css", "a.js", "a.ts", "a.json", "a.xml", "a.c", "a.CPP", "a.py", "a.java", "a.tex", "a.m"]) expect(squeezes(n), n).toBe(true);
    // Larger than one slice, so the parts of several files are mixed while packing.
    const data = new Uint8Array(5 * 1024 * 1024 + 7).map((_, i) => i % 97), names = ["a.pdf", "b.txt", "c.zip"];
    const r = await bulkZip(many(3, (i) => names[i]), "c", { signal: never, load: async () => data.slice() });
    const raw = new Uint8Array(await r.zip!.arrayBuffer()), seen: Record<string, number> = {};
    const z = unzipSync(raw, { filter: (f) => { seen[f.name] = f.compression; return true; } });
    expect(seen).toEqual({ "c/s/a.pdf": 0, "c/s/b.txt": 8, "c/s/c.zip": 0 });
    for (const n of names) { expect(z[`c/s/${n}`].length).toBe(data.length); expect(Buffer.compare(z[`c/s/${n}`], data)).toBe(0); }
    expect(raw.length).toBeLessThan(2.1 * data.length);
  });
  it("reports a busy site only when asked to, and goes to the extension first once it was needed", async () => {
    const u = `${url("1/a.pdf")}&token=t`, site = "https://moodle.example.ac.il", busy = async () => new Response("<html>", { status: 503, headers: { "retry-after": "7" } });
    await expect(loadSubmission(u, "a.pdf", { siteUrl: site, retries: true, fetchImpl: busy })).rejects.toMatchObject({ status: 503, waitMs: 7000 });
    await expect(loadSubmission(u, "a.pdf", { siteUrl: site, fetchImpl: busy, ext: { version: () => null, fetch: async () => { throw new Error(); } } })).rejects.toMatchObject({ code: "blocked" });
    let direct = 0;
    const load = moodleLoader({ fileUrl: (x) => x }, { siteUrl: site }, (a, n, o) => loadSubmission(a, n, { ...o, fetchImpl: async () => { direct++; throw new TypeError("Failed to fetch"); }, ext: { version: () => "9.9.9", fetch: async () => ({ bytes: new Uint8Array(2), type: "application/pdf" }) } }));
    for (const f of many(4)) expect((await load(f, never)).length).toBe(2);
    expect(direct).toBe(1);
  });
  it("adds the token only in the loader, never to the report", async () => {
    let asked = "";
    const load = moodleLoader({ fileUrl: (u) => `${u}&token=SECRET` }, { siteUrl: "https://moodle.example.ac.il" }, async (u) => { asked = u; throw new SubmissionError("blocked"); });
    const r = await bulkZip(collectFiles(sections).slice(0, 1), "c", { signal: never, load });
    expect(asked).toContain("SECRET"); expect(JSON.stringify(r.failed)).not.toContain("SECRET");
  });
  it("switches Moodle's forced download on and off", () => {
    expect(withDownload(url("1/a.pdf"), false)).toBe("https://moodle.example.ac.il/webservice/pluginfile.php/1/a.pdf");
    expect(withDownload("https://m.il/pluginfile.php/1/a.pdf?token=t", true)).toContain("forcedownload=1");
  });
});
