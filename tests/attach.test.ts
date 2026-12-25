import { beforeEach, describe, expect, it, vi } from "vitest";
import { AttachError, arrived, draftWith, makeMarked, readAllowed, uniqueNames } from "../src/staff/attach";
import { canMake, clearMarks, docKey, editDoc, putMark } from "../src/staff/annotate";
import type { SubmissionStatus } from "../src/moodle/client";

const status = (...names: string[]): SubmissionStatus => ({ feedback: { plugins: [{ type: "comments" }, { type: "file", fileareas: [{ area: "feedback_files", files: names.map((n) => ({ filename: n, fileurl: `https://m/${n}` })) }] }] } });
const pdf = (n: string) => new File(["x"], n, { type: "application/pdf" });
const client = (by: Record<number, SubmissionStatus | Error>) => {
  const up: [string, number][] = [];
  return { up, submissionFor: vi.fn(async (_: number, u: number) => { const s = by[u]; if (s instanceof Error) throw s; return s; }), file: vi.fn(async () => new Blob(["old"])), uploadDraft: vi.fn(async (f: File, id = 0) => { up.push([f.name, id]); return 77; }) };
};
describe("marked files as Moodle feedback", () => {
  beforeEach(() => clearMarks());
  it("sends the feedback files that were there again, since Moodle replaces the whole list", async () => {
    const c = client({ 5: status("solution.pdf", "hw_graded.pdf") });
    expect(await draftWith(c, { assignId: 1, userid: 5 }, [pdf("hw_graded.pdf")])).toBe(77);
    expect(c.up).toEqual([["solution.pdf", 0], ["hw_graded.pdf", 77]]); // the older marked copy is replaced, not doubled
  });
  it("uploads nothing when the present files can't be read", async () => {
    const c = client({ 5: new Error("no") });
    await expect(draftWith(c, { assignId: 1, userid: 5 }, [pdf("a.pdf")])).rejects.toMatchObject({ code: "read" });
    expect(c.up).toEqual([]);
    const d = client({ 5: status("a.txt") }); d.file.mockRejectedValue(new Error("HTTP 404"));
    await expect(draftWith(d, { assignId: 1, userid: 5 }, [pdf("b.pdf")])).rejects.toMatchObject({ code: "read" });
    expect(d.up).toEqual([]);
  });
  it("a group save stops when another member has a file of their own", async () => {
    const c = client({ 5: status(), 6: status("only-mine.pdf") });
    await expect(draftWith(c, { assignId: 1, userid: 5, groupid: 2, members: [5, 6] }, [pdf("a.pdf")])).rejects.toMatchObject({ code: "group" });
  });
  it("says whether the files really arrived", async () => {
    expect(await arrived(client({ 5: status("a.pdf") }), { assignId: 1, userid: 5 }, [pdf("a.pdf")])).toBe(true);
    expect(await arrived(client({ 5: status() }), { assignId: 1, userid: 5 }, [pdf("a.pdf")])).toBe(false);
    expect(await arrived(client({ 5: new Error("x") }), { assignId: 1, userid: 5 }, [pdf("a.pdf")])).toBeNull();
  });
  it("reads whether feedback files are on", () => {
    const c = (value: string) => [{ plugin: "file", subtype: "assignsubmission", name: "enabled", value: "1" }, { plugin: "file", subtype: "assignfeedback", name: "enabled", value }];
    expect([readAllowed(c("1")), readAllowed(c("0")), readAllowed([]), readAllowed(c("1").slice(0, 1))]).toEqual([true, false, undefined, undefined]);
  });
  it("makes one PDF for each marked file, with names that don't collide", async () => {
    expect(uniqueNames(["a_graded.pdf", "a_graded.pdf", "b.pdf"])).toEqual(["a_graded.pdf", "a_graded_2.pdf", "b.pdf"]);
    const k = docKey("1:5", "https://m/a.pdf");
    editDoc(k, (d) => putMark(d, 1, { id: "m", k: "stamp", x: 0.5, y: 0.5, s: "✓", c: "#0f0" }));
    await expect(makeMarked([k])).rejects.toBeInstanceOf(AttachError);
    canMake(k, "a.pdf", async () => ({ bytes: new Uint8Array([1]), redrawn: false }));
    expect((await makeMarked([k])).map((x) => x.file.name)).toEqual(["a_graded.pdf"]);
  });
});
