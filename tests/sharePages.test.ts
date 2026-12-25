import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

const meta = (h: string, p: string) => h.match(new RegExp(`property="${p}" content="([^"]+)"`))?.[1] ?? "";
describe("links sent in WhatsApp groups", () => {
  for (const [file, url] of [["index.html", ""], ["public/technion.html", "technion"], ["public/tau.html", "tau"], ["public/bgu.html", "bgu"], ["public/msc.html", "msc"]]) {
    it(`${file} has a title, a text and a light preview picture`, () => {
      const h = readFileSync(file, "utf8"), site = "https://havruta-app.github.io/";
      expect(meta(h, "og:url")).toBe(site + url);
      expect(meta(h, "og:title")).toContain("חברותא");
      expect(meta(h, "og:description").length).toBeGreaterThan(40);
      const img = "public/" + meta(h, "og:image").replace(site, "");
      expect(statSync(img).size).toBeLessThan(300_000); // WhatsApp may skip heavier ones
      for (const [, f] of h.matchAll(/(?:src|href)="\.\/([^"?#]+)/g)) expect(existsSync(`public/${f}`), f).toBe(true);
    });
  }
  it("haifa.html only leads to the app", () => {
    const h = readFileSync("public/haifa.html", "utf8");
    expect(h).toContain('http-equiv="refresh" content="0; url=./"');
    expect(h.length).toBeLessThan(1000);
  });
});
