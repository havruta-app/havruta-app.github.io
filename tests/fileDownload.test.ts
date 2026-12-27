import { describe, expect, it, vi } from "vitest";
import { downloadAddress, downloadOne, loaderFor } from "../src/moodle/fileDownload";
import { moodleLoader } from "../src/moodle/bulkDownload";
import { loadSubmission, MAX_FILE, SubmissionError, type LoadOptions } from "../src/staff/submissionLoader";
import { MoodleClient } from "../src/moodle/client";

const SITE = "https://moodle.example.ac.il", TOKEN = "0123456789abcdef0123456789abcdef", bytes = new TextEncoder().encode("%PDF-1.4");
const f = { fileurl: `${SITE}/pluginfile.php/1/mod_resource/content/2/a.pdf?forcedownload=1`, filename: "הרצאה 1 — מבוא.pdf" };
const client = new MoodleClient({ siteUrl: SITE, token: TOKEN });
/** The real loader of the ZIP, with a stand-in for the network and the extension. */
const run = async (o: Pick<LoadOptions, "fetchImpl" | "ext">, file: Parameters<typeof downloadOne>[0] = f) => {
  const save = vi.fn(), load = moodleLoader(client, { siteUrl: SITE }, (u, n, x) => loadSubmission(u, n, { ...x, ...o }));
  return { r: await downloadOne(file, { load, save, address: () => downloadAddress({}, client, file.fileurl) }), save };
};
const none = { version: () => null, fetch: vi.fn() }, cors = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;

describe("one course file", () => {
  it("is fetched from the address that takes the token, and saved under its own name", async () => {
    const seen: string[] = [], { r, save } = await run({ ext: none, fetchImpl: (async (u: string) => { seen.push(u); return new Response(bytes, { headers: { "content-type": "application/pdf" } }); }) as typeof fetch });
    expect(r).toBe("saved"); expect(save).toHaveBeenCalledWith(bytes, f.filename);
    expect(seen).toHaveLength(1); expect(seen[0]).toContain("/webservice/pluginfile.php/1/"); expect(seen[0]).toContain(`token=${TOKEN}`);
  });
  it("comes through the extension when the site blocks other pages", async () => {
    const ext = { version: () => "0.12.1", fetch: vi.fn(async () => ({ bytes, type: "application/pdf" })) }, { r, save } = await run({ ext, fetchImpl: cors });
    expect(r).toBe("saved"); expect(ext.fetch).toHaveBeenCalledOnce(); expect(save).toHaveBeenCalledWith(bytes, f.filename);
  });
  it("a login page or an error dressed as a file is never saved", async () => {
    const html = await run({ ext: none, fetchImpl: (async () => new Response("<!DOCTYPE html><html>login")) as typeof fetch });
    expect(html.save).not.toHaveBeenCalled(); expect(html.r).not.toBe("saved");
    const json = (code: string) => run({ ext: none, fetchImpl: (async () => new Response(JSON.stringify({ error: "x", errorcode: code }), { headers: { "content-type": "application/json" } })) as typeof fetch });
    await expect(json("invalidtoken")).rejects.toMatchObject({ code: "expired" }); await expect(json("filenotfound")).rejects.toMatchObject({ code: "missing" });
  });
  it("nothing can fetch it: the browser gets the address, as a download", async () => {
    const { r, save } = await run({ ext: none, fetchImpl: cors }); expect(save).not.toHaveBeenCalled();
    const u = new URL((r as { address: string }).address); expect([u.pathname.startsWith("/webservice/pluginfile.php/"), u.searchParams.get("token"), u.searchParams.get("forcedownload")]).toEqual([true, TOKEN, "1"]);
  });
  it("a file too large for memory goes straight to the browser", async () => {
    const load = vi.fn(); expect(await downloadOne({ ...f, size: MAX_FILE + 1 }, { load, address: () => "a" })).toEqual({ address: "a" }); expect(load).not.toHaveBeenCalled();
    expect(await downloadOne(f, { load: async () => { throw new SubmissionError("tooBig"); }, address: () => "a" })).toEqual({ address: "a" });
  });
  it("the token stays with this Moodle, and an account without one keeps the page's address", async () => {
    expect(downloadAddress({}, client, "https://other.example.com/pluginfile.php/1/a.pdf")).not.toContain(TOKEN);
    expect(downloadAddress({ authMode: "session" } as never, { fileUrl: (u) => u }, f.fileurl)).toContain(`${SITE}/pluginfile.php/`);
    expect(await loaderFor({ siteUrl: SITE } as never, client)).toBeTypeOf("function");
  });
});
