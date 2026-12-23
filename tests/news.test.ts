import { existsSync, readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import data from "../src/news/posts.json";
import { fmtDate } from "../src/news/date";

describe("the posts of the About us screen", () => {
  it("every picture and video is there, and nothing is left over", () => {
    const want = [...data.posts.flatMap((p) => [`p${p.id}-s.webp`, ...p.slides.map((_, i) => `p${p.id}-${i + 1}.webp`)]), ...data.videos.flatMap((v) => [`v${v.id}.mp4`, `v${v.id}-s.webp`])];
    for (const f of want) expect(existsSync(`public/news/${f}`), f).toBe(true);
    expect(readdirSync("public/news").sort()).toEqual([...want].sort());
  });
  it("stays light", () => {
    for (const f of readdirSync("public/news")) expect(statSync(`public/news/${f}`).size, f).toBeLessThan(f.endsWith(".mp4") ? 2_500_000 : 250_000);
  });
  it("has nothing that belongs only to Instagram", () => {
    expect(JSON.stringify(data)).not.toMatch(/בביו|#|שמרו את הפוסט|\p{Extended_Pictographic}/u);
    for (const x of [...data.posts, ...data.videos]) { expect(x.he && x.en && x.hook).toBeTruthy(); expect(x.text.length).toBeGreaterThan(1); }
  });
  it("shows the same day everywhere", () => { expect(fmtDate("2026-12-22", "en")).toBe("22 December 2026"); });
});
