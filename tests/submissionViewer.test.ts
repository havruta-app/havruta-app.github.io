import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { FileCache, SubmissionError, disguisedError, loadSubmission, normalizeFileUrl, proxyRequest, type LoadOptions } from "../src/staff/submissionLoader";
import { ZipError, decodeText, docxBlocks, fixZipName, kindOf, listZip, notebookCells, readDocx, readZipEntry } from "../src/staff/submissionFormats";
import { ExtensionFileError, extensionSupportsFiles } from "../src/moodle/extension";
// @ts-expect-error plain JS without types
import worker from "../tools/moodle-proxy-worker.js";

const SITE = "https://moodle.example.ac.il/moodle";
const URL1 = `${SITE}/webservice/pluginfile.php/12/assignsubmission_file/submission_files/7/%D7%AA%201.pdf?token=SECRET`;
const pdf = strToU8("%PDF-1.4 hello");
const ok = (b: Uint8Array, type = "application/pdf") => new Response(b as BodyInit, { headers: { "content-type": type } });

describe("submission file addresses", () => {
  it("uses the token address and keeps other parameters", () => {
    const u = new URL(normalizeFileUrl(`${SITE}/pluginfile.php/12/a/b.pdf?forcedownload=1&x=%26y`, { token: "T K&", siteUrl: SITE }));
    expect(u.pathname).toBe("/moodle/webservice/pluginfile.php/12/a/b.pdf");
    expect(u.searchParams.get("token")).toBe("T K&");
    expect(u.searchParams.get("x")).toBe("&y");
    expect(u.searchParams.get("forcedownload")).toBe("0");
    expect(normalizeFileUrl(URL1)).toBe(URL1);
  });
  it("never adds the token to another site", () => {
    expect(normalizeFileUrl("https://evil.example/pluginfile.php/1/a.pdf", { token: "T", siteUrl: SITE })).not.toContain("token");
  });
});

describe("answers that are not the file", () => {
  it("spots Moodle's JSON error and login page behind a 200", () => {
    expect(disguisedError(strToU8('{"error":"Invalid token","errorcode":"invalidtoken"}'), "application/json", "a.pdf")).toEqual({ kind: "moodle", code: "invalidtoken" });
    expect(disguisedError(strToU8('{"exception":"moodle_exception","message":"x"}'), "", "a.json")?.kind).toBe("moodle");
    expect(disguisedError(strToU8("<!DOCTYPE html><html>login"), "text/html", "a.pdf")).toEqual({ kind: "html" });
    expect(disguisedError(strToU8('<!DOCTYPE html><input name="logintoken">'), "text/html", "index.html")).toEqual({ kind: "html" });
  });
  it("leaves students' own files alone", () => {
    expect(disguisedError(strToU8('{"error":"handled"}'), "application/json", "config.json")).toBeNull();
    expect(disguisedError(strToU8("<!DOCTYPE html><h1>My page</h1>"), "text/html", "index.html")).toBeNull();
    expect(disguisedError(pdf, "application/pdf", "a.pdf")).toBeNull();
  });
});

describe("the three ways to get a file", () => {
  const run = (o: { direct?: () => Promise<Response>; proxy?: () => Promise<Response>; version?: string | null; ext?: () => Promise<{ bytes: Uint8Array; type: string }>; proxyUrl?: string }) => {
    const order: string[] = [];
    const down = () => Promise.reject(new TypeError("Failed to fetch"));
    const fetchImpl = vi.fn(async (u: string) => { const px = String(u).startsWith("https://px"); order.push(px ? "proxy" : "direct"); return (px ? o.proxy : o.direct ?? down)?.() ?? down(); });
    const opts: LoadOptions = { siteUrl: SITE, proxyUrl: o.proxyUrl, fetchImpl: fetchImpl as unknown as typeof fetch,
      ext: { version: () => o.version ?? null, fetch: async () => { order.push("extension"); return (o.ext ?? down)(); } } };
    return { order, fetchImpl, result: loadSubmission(URL1, "a.pdf", opts) };
  };
  it("stops at the browser when it works, and never lets the browser cache the file", async () => {
    const r = run({ direct: async () => ok(pdf), version: "0.7.0", proxyUrl: "https://px.example" });
    expect((await r.result).via).toBe("direct");
    expect(r.order).toEqual(["direct"]);
    expect(r.fetchImpl.mock.calls[0]).toMatchObject([URL1, { mode: "cors", cache: "no-store", credentials: "omit" }]);
  });
  it("goes browser, extension, proxy", async () => {
    const a = run({ version: "0.7.0", ext: async () => ({ bytes: pdf, type: "application/pdf" }) });
    expect((await a.result).via).toBe("extension");
    const b = run({ version: "0.7.0", ext: async () => { throw new ExtensionFileError("NETWORK"); }, proxyUrl: "https://px.example/", proxy: async () => ok(pdf) });
    expect((await b.result).via).toBe("proxy");
    expect(b.order).toEqual(["direct", "extension", "proxy"]);
    const c = run({ direct: async () => ok(strToU8("<html>login"), "text/html"), proxyUrl: "https://px.example", proxy: async () => ok(pdf) });
    expect((await c.result).via).toBe("proxy");
  });
  it("says why when nothing works, without the token", async () => {
    for (const [version, ext, code] of [[null, "none", undefined], ["0.6.0", "old", undefined], ["0.7.0", "noAccess", "NO_PERMISSION"], ["0.7.0", "failed", "NETWORK"]] as const) {
      const r = run({ version, ext: async () => { throw new ExtensionFileError(code ?? ""); } });
      const e = await r.result.catch((x: SubmissionError) => x) as SubmissionError;
      expect(e).toMatchObject({ code: "blocked", ext });
      expect(`${e.message} ${e.stack} ${JSON.stringify(e)}`).not.toContain("SECRET");
      expect(r.order.includes("extension")).toBe(version === "0.7.0");
    }
  });
  it("a real Moodle refusal or a huge file is final", async () => {
    const a = run({ direct: async () => ok(strToU8('{"error":"x","errorcode":"invalidtoken"}'), "application/json"), version: "0.7.0" });
    await expect(a.result).rejects.toMatchObject({ code: "expired" });
    expect(a.order).toEqual(["direct"]);
    const b = run({ direct: async () => new Response("x", { headers: { "content-length": String(60 * 1024 * 1024) } }) });
    await expect(b.result).rejects.toMatchObject({ code: "tooBig" });
  });
  it("stops when the grader moves on", async () => {
    const ctl = new AbortController(); ctl.abort();
    await expect(loadSubmission(URL1, "a.pdf", { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
  it("sends the token to the proxy in the body, only for the user's Moodle", async () => {
    const p = proxyRequest(URL1, SITE, "https://px.example/")!;
    expect(p.url).not.toContain("SECRET");
    expect(p.body.get("token")).toBe("SECRET");
    expect(new URL(p.url).searchParams.get("path")).toBe("/webservice/pluginfile.php/12/assignsubmission_file/submission_files/7/%D7%AA%201.pdf");
    expect(proxyRequest("https://other.example/webservice/pluginfile.php/1/a", SITE, "https://px.example")).toBeNull();
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => { seen.push(u); return ok(pdf); });
    const env = { ALLOWED_HOSTS: "moodle.example.ac.il" };
    const good = await worker.fetch(new Request(p.url, { method: "POST", body: p.body }), env);
    expect(good.status).toBe(200);
    expect(good.headers.get("cache-control")).toBe("no-store");
    const bad = p.url.replace(/path=.*/, `path=${encodeURIComponent("/webservice/pluginfile.php/../../admin/index.php")}`);
    expect((await worker.fetch(new Request(bad, { method: "POST", body: "" }), env)).status).toBe(400);
    expect(seen).toHaveLength(1);
    vi.unstubAllGlobals();
  });
  it("only new extensions are asked for files", () => {
    expect([null, "0.6.0", "0.7.0", "1.0.0"].map(extensionSupportsFiles)).toEqual([false, false, true, true]);
  });
});

describe("memory cache", () => {
  const f = (n: number) => ({ bytes: new Uint8Array(n), type: "", via: "direct" as const });
  it("keeps the last used files, within a size limit", () => {
    const c = new FileCache(2, 100);
    c.put("a", f(10)); c.put("b", f(10)); c.get("a"); c.put("c", f(10));
    expect([!!c.get("a"), !!c.get("b"), !!c.get("c")]).toEqual([true, false, true]);
    c.put("d", f(95));
    expect(c.size).toBe(1);
    c.put("e", f(101));
    expect(c.get("e")).toBeUndefined();
  });
  it("a load that ends after clearing is not kept", () => {
    const c = new FileCache(), ticket = c.ticket();
    c.put("a", f(1)); c.clear(); c.put("b", f(1), ticket);
    expect(c.size).toBe(0);
  });
});

describe("ZIP limits", () => {
  it("lists and opens files, without junk entries", async () => {
    const z = zipSync({ "a/x.py": strToU8("print(1)"), "a/b.txt": strToU8("hi"), "__MACOSX/a/._x.py": strToU8("j"), "a/.DS_Store": strToU8("j") });
    expect((await listZip(z)).map((e) => e.path)).toEqual(["a/b.txt", "a/x.py"]);
    expect(decodeText(await readZipEntry(z, "a/x.py"))).toBe("print(1)");
  });
  it("refuses too many files, too much data, and lying sizes", async () => {
    const many = zipSync(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.txt`, strToU8("x")])));
    const lim = { entries: 10, entryBytes: 1e6, totalBytes: 1e6, ratio: 1000 };
    await expect(listZip(many, lim)).rejects.toMatchObject({ code: "tooMany" });
    const bomb = zipSync({ "0.txt": new Uint8Array(3_000_000) }, { level: 9 });
    await expect(listZip(bomb, lim)).rejects.toMatchObject({ code: "tooBig" });
    await expect(readZipEntry(bomb, "0.txt", 1e6)).rejects.toMatchObject({ code: "tooBig" });
    // The index claims 100 bytes; the data holds 3 MB.
    const lie = bomb.slice(), dv = new DataView(lie.buffer);
    for (let i = 0; i < lie.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint32(i + 24, 100, true);
    const r = await readZipEntry(lie, "0.txt").catch((e) => e);
    expect(r instanceof ZipError || r.length <= 100).toBe(true);
    await expect(listZip(strToU8("PK not a zip"))).rejects.toMatchObject({ code: "bad" });
  });
  it("repairs old Hebrew names", () => { expect(fixZipName("\u009a\u0099/a.py")).toBe("תש/a.py"); expect(fixZipName("é.py")).toBe("é.py"); });
});

describe("what is shown", () => {
  it("goes by content, then by name", () => {
    expect(kindOf("work.txt", pdf)).toBe("pdf");
    expect(kindOf("a.html", strToU8("<script>alert(1)</script>"))).toBe("text");
    expect(kindOf("a.svg", strToU8("<svg onload='alert(1)'/>"))).toBe("image");
    expect(kindOf("a.docx", zipSync({ a: strToU8("x") }))).toBe("docx");
    expect(kindOf("a.pdf", strToU8("nope"))).toBe("pdf");
    expect(kindOf("Makefile", strToU8("all:"))).toBe("text");
    expect(kindOf("a.rar", strToU8("Rar!"))).toBe("other");
  });
  it("reads old Hebrew text files", () => {
    expect(decodeText(new Uint8Array([0xf9, 0xec, 0xe5, 0xed]))).toBe("שלום");
    expect(decodeText(strToU8("שלום"))).toBe("שלום");
  });
  it("the viewer never turns a submission into markup", () => {
    const src = readFileSync("src/staff/SubmissionViewer.tsx", "utf8");
    expect(src).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<iframe|srcDoc|SafeHtml/);
    for (const f of ["SubmissionViewer.tsx", "submissionLoader.ts", "submissionFormats.ts", "annotate.ts", "exportPdf.ts", "session.ts", "openFile.ts", "aiReview.ts", "Marks.tsx", "MarkBar.tsx"])
      expect(readFileSync(`src/staff/${f}`, "utf8"), f).not.toMatch(/localStorage\.|sessionStorage\.|indexedDB|caches\.|setKV|console\./);
    expect(src.match(/createObjectURL/g)?.length).toBe(src.match(/revokeObjectURL/g)?.length);
  });
  it("Word: headings, lists, tables and escaped text", async () => {
    const xml = `<w:body><w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>T</w:t></w:r></w:p><w:p><w:pPr><w:numPr/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>a &lt;b&gt;</w:t></w:r><w:r><w:t xml:space="preserve"> c</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl></w:body>`;
    const want = [{ t: "p", level: 2, list: false, runs: [{ text: "T" }] }, { t: "p", level: 0, list: true, runs: [{ text: "a <b>", b: true }, { text: " c" }] }, { t: "table", rows: [["1", ""]] }];
    expect(docxBlocks(xml)).toEqual(want);
    expect(await readDocx(zipSync({ "word/document.xml": strToU8(xml) }))).toEqual(want);
  });
  it("notebooks: text and pictures only, HTML output dropped", () => {
    const c = notebookCells(JSON.stringify({ cells: [{ cell_type: "code", source: ["a\n", "b"], outputs: [
      { data: { "text/html": "<img onerror=x>", "text/plain": "T" } }, { data: { "image/png": "iVBO\n" } }, { data: { "image/png": '"><script>' } }, { output_type: "error", traceback: ["\u001b[31mBoom\u001b[0m"] }] }] }));
    expect(c).toEqual([{ type: "code", source: "a\nb", out: [{ t: "text", text: "T" }, { t: "image", src: "data:image/png;base64,iVBO" }, { t: "error", text: "Boom" }] }]);
    expect(() => notebookCells("{}")).toThrow();
  });
});
