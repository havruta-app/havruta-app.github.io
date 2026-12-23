import { describe, expect, it } from "vitest";
import { unzipSync, strToU8 } from "fflate";
import { bulkZip, collectFiles, kindOf, moodleLoader, safePart, zipPaths } from "../src/moodle/bulkDownload";
import { hasFiles, withDownload } from "../src/moodle/fileLinks";
import { SubmissionError } from "../src/staff/submissionLoader";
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
  it("never runs more than three at once, goes on after failures and reports them", async () => {
    const files = collectFiles(sections); let now = 0, top = 0; const seen: number[] = [];
    const r = await bulkZip(files, "c", { signal: never, onProgress: (p) => seen.push(p.done), load: async (f) => {
      top = Math.max(top, ++now); await new Promise((ok) => setTimeout(ok, 5)); now--;
      if (f.name === "Slides.pdf") throw new SubmissionError("blocked");
      if (f.section === "..") throw new TypeError("Failed to fetch");
      return strToU8(f.url);
    } });
    expect(top).toBe(3); expect(seen).toEqual([1, 2, 3, 4, 5]);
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
