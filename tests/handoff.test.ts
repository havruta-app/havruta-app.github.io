import { describe, expect, it } from "vitest";
import { buildHandOff, HAND_LIMIT, handSources } from "../src/chat/handoff";
import type { Passage, Source } from "../src/chat/sources";
import { parseBatch } from "../src/study/batch";

const pages = (name: string, n: number, len = 700): Passage[] => Array.from({ length: n }, (_, i) => ({ label: `${name} · ${i + 1}`, text: `${i === 30 ? "עץ אדום שחור הוא עץ מאוזן. " : ""}עמוד ${i + 1} ${"מילה ".repeat(len / 5)}` }));
const src = (id: string, kind: Source["kind"], p: Passage[], x: Partial<Source> = {}): Source => ({ id, kind, label: id, size: 1, load: async () => p, ...x });

describe("material to paste into another chat", () => {
  it("a short course goes in whole, with the question first", async () => {
    const r = (await buildHandOff([src("הרצאה", "file", pages("הרצאה", 3))], "summary", "", "he"))!;
    expect(r).toMatchObject({ used: 3, of: 3, from: ["הרצאה"] });
    expect(r.text.startsWith("סכם לי")).toBe(true);
  });
  it("a long one never passes the limit: spread evenly, or the best matches for a topic", async () => {
    const long = [src("a", "file", pages("a", 60)), src("b", "file", pages("b", 60))];
    const all = (await buildHandOff(long, "exam", "", "he"))!;
    expect(all.text.length).toBeLessThanOrEqual(HAND_LIMIT);
    expect(all.used).toBeGreaterThan(10); expect(all.from).toEqual(["a", "b"]);
    const one = (await buildHandOff(long, "explain", "עץ אדום שחור", "he"))!;
    expect(one.text.length).toBeLessThanOrEqual(HAND_LIMIT);
    expect(one.text).toContain("--- 1. a · 31 ---");
    const huge = (await buildHandOff([src("x", "file", pages("x", 1, 90_000))], "summary", "", "en"))!;
    expect(huge.text.length).toBe(HAND_LIMIT);
  });
  it("grades, deadlines and what is switched off stay out", async () => {
    const all = [src("n", "note", pages("n", 1)), src("f", "file", pages("f", 1), { off: true }), { id: "g", kind: "grades", label: "g", size: 1, text: "SECRET 97" }, { id: "d", kind: "deadlines", label: "d", size: 1, text: "SECRET due" }] as Source[];
    expect(handSources(all).map((s) => s.id)).toEqual(["n"]);
    expect((await buildHandOff(all, "summary", "", "he"))!.text).not.toMatch(/SECRET|f · 1/);
    expect(await buildHandOff(all.slice(1), "summary", "", "he")).toBeNull();
  });
  it("cards come back in a form the app reads", () => {
    expect(parseBatch("מה זה AVL? ; עץ מאוזן")).toEqual([expect.objectContaining({ front: "מה זה AVL?", back: "עץ מאוזן" })]);
  });
});
