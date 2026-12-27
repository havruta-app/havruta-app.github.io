import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { generateSecretKey } from "nostr-tools";
const data = vi.hoisted(() => ({ h: null as unknown }));
vi.mock("../src/campus/data", async (orig) => ({ ...(await orig<object>()), loadHistograms: async () => { if (data.h instanceof Error) throw data.h; return data.h; } }));
import { cleanReview, gradeCounts } from "../src/social/reviewBody";
import { mergeReviews, readReview, reviewEvent } from "../src/social/reviews";
import { hasOfficialGrades } from "../src/campus/official";

const base = { hours: 5, fair: 3, material: 3, rec: true }, KEY = "a".repeat(64);
describe("grade ranges in course reviews", () => {
  it("only a real range is kept; without one the review stays as it was", () => {
    expect(cleanReview({ ...base, grade: 9 })?.grade).toBe(9);
    for (const grade of [-1, 10, 3.5, "9", 97, null, undefined]) { const r = cleanReview({ ...base, grade }); expect(r).toEqual(base); }
  });
  it("shows nothing below five students, and counts each once", () => {
    const four = [1, 2, 3, 4].map((grade) => ({ grade }));
    expect(gradeCounts([...four, {}, {}, {}])).toBeNull();
    expect(gradeCounts([...four, { grade: 4 }])).toEqual([0, 1, 1, 1, 2, 0, 0, 0, 0, 0]);
    const sk = generateSecretKey(), now = Math.floor(Date.now() / 1000);
    const store = [0, 1, 2, 3, 4, 5].reduce((s, i) => mergeReviews(s, [readReview(reviewEvent(sk, KEY, { ...base, grade: i }, now - 10 + i), KEY)!]), {});
    expect(Object.keys(store)).toHaveLength(1);
  });
  it("never beside official grades, also when those can't be read", async () => {
    expect(await hasOfficialGrades("il-huji", "67101")).toBe(false);
    data.h = { v: 1, courses: { "02340218": [["2025a", "final", 100, 90, 80, 81, 20, 100, 0]] } };
    expect(await hasOfficialGrades("il-technion", "02340218")).toBe(true);
    expect(await hasOfficialGrades("il-technion", "99999999")).toBe(false);
    data.h = new Error("offline");
    expect(await hasOfficialGrades("il-technion", "02340218")).toBe(true);
  });
});
