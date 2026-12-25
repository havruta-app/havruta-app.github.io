import { describe, expect, it } from "vitest";
import { dropBadFiles, isLoadError } from "../src/pwa/heal";

const store = (all: Record<string, Record<string, string>>) => ({
  keys: async () => Object.keys(all),
  open: async (n: string) => ({
    keys: async () => Object.keys(all[n]).map((url) => ({ url })),
    match: async (q: { url: string }) => new Response("x", { headers: { "content-type": all[n][q.url] } }),
    delete: async (q: { url: string }) => delete all[n][q.url],
  }),
}) as unknown as CacheStorage;

describe("repairing files that failed to load", () => {
  it("removes only code and style files that are really web pages", async () => {
    const all = { a: { "https://x/index.html": "text/html", "https://x/assets/A-1.js": "text/html; charset=utf-8", "https://x/assets/B-1.js?__WB_REVISION__=1": "text/javascript" }, b: { "https://x/assets/C-1.css": "text/html", "https://x/assets/p.webp": "text/html" } };
    expect(await dropBadFiles(store(all))).toBe(2);
    expect(Object.keys(all.a)).toEqual(["https://x/index.html", "https://x/assets/B-1.js?__WB_REVISION__=1"]); expect(Object.keys(all.b)).toEqual(["https://x/assets/p.webp"]);
  });
  it("knows a missing file from an ordinary crash, in each browser's words", () => {
    for (const m of ["Failed to fetch dynamically imported module: https://x/a.js", "error loading dynamically imported module: x", "Importing a module script failed.", "'text/html' is not a valid JavaScript MIME type.", "Unable to preload CSS for /a.css"]) expect(isLoadError(new Error(m)), m).toBe(true);
    expect(isLoadError(new TypeError("x is undefined"))).toBe(false);
  });
});
