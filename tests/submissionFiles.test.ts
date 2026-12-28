import { describe, expect, it, vi } from "vitest";
import { MoodleClient } from "../src/moodle/client";
import { ANY, acceptedList, addFiles, badgeOf, checkFiles, isAllowed, keptFiles, kindOfFile, missingFiles, parseTypes, readRules } from "../src/moodle/submissionFiles";

const f = (name: string, type = "", size = 10) => ({ name, type, size });
const cfg = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ plugin: "file", subtype: "assignsubmission", name, value }));

describe("an assignment without a restriction", () => {
  it("takes every file, also when the browser gives no type", () => {
    for (const n of ["hw.ipynb", "a.pptx", "a.docx", "a.xlsx", "a.py", "a.m", "a.tex", "a.tar.gz", "a.7z", "a.rar", "a.mat", "a.stl", "Makefile", "תרגיל 1.ipynb"]) {
      for (const type of ["", "application/octet-stream"]) expect(checkFiles([f(n, type)], ANY), n).toEqual([]);
    }
  });
  it("is what an empty, missing or * list means", () => {
    for (const l of [undefined, null, "", "  ", "*", ".pdf, *", "*.*"]) expect(parseTypes(l)).toBeNull();
    expect(readRules(undefined)).toEqual({ types: null, maxFiles: undefined, maxBytes: undefined });
  });
});

describe("the lecturer's list", () => {
  it("is split on commas, semicolons and spaces, in any case, with or without the dot", () => {
    expect(parseTypes(".PDF, *.ipynb;pptx\n.Tar.GZ")).toEqual([".pdf", ".ipynb", ".pptx", ".tar.gz"]);
  });
  it("matches endings whatever the case and the browser's type", () => {
    const t = parseTypes(".ipynb,.pdf,.tar.gz");
    for (const n of ["HW.IPYNB", "a.b.pdf", "code.tar.gz"]) expect(isAllowed(f(n), t), n).toBe(true);
    for (const n of ["a.docx", "a.gz", "ipynb", "a.pdf.exe"]) expect(isAllowed(f(n), t), n).toBe(false);
    expect(isAllowed(f("a.docx", "application/octet-stream"), t)).toBe(false);
  });
  it("knows Moodle's groups", () => {
    const cases: [string, string[], string][] = [
      ["document", ["a.pdf", "a.DOCX", "a.odt"], "a.pptx"], ["presentation", ["a.pptx", "a.odp"], "a.pdf"], ["spreadsheet", ["a.xlsx", "a.csv"], "a.docx"],
      ["archive", ["a.zip", "a.7z", "a.tar.gz"], "a.pdf"], ["sourcecode", ["a.py", "a.m", "a.ipynb"], "a.pdf"], ["web_image", ["a.png", "a.svg"], "a.tiff"],
      ["audio", ["a.mp3"], "a.mp4"], ["video", ["a.mp4"], "a.mp3"],
    ];
    for (const [g, yes, no] of cases) {
      for (const n of yes) expect(isAllowed(f(n), parseTypes(g)), `${g} ${n}`).toBe(true);
      expect(isAllowed(f(no), parseTypes(g)), `${g} ${no}`).toBe(false);
    }
  });
  it("reads MIME types by the file's name first, then by the browser's type", () => {
    expect(isAllowed(f("a.PNG"), parseTypes("image/*"))).toBe(true);
    expect(isAllowed(f("a.avif", "image/avif"), parseTypes("image/*"))).toBe(true);
    expect(isAllowed(f("a.pdf", "application/pdf"), parseTypes("image/*"))).toBe(false);
    expect(isAllowed(f("a.pdf"), parseTypes("application/pdf"))).toBe(true);
    expect(isAllowed(f("a.docx"), parseTypes("application/pdf"))).toBe(false);
    // A type we don't know and a browser that says nothing: Moodle decides, we don't block.
    expect(isAllowed(f("a.xyz"), parseTypes("application/x-strange"))).toBe(true);
    expect(isAllowed(f("a.pdf", "application/pdf"), parseTypes("application/x-strange"))).toBe(false);
  });
  it("is shown as plain endings", () => {
    expect(acceptedList(parseTypes("pdf, web_image")!)).toEqual([".pdf", ".gif", ".jpe", ".jpeg", ".jpg", ".png", ".svg", ".svgz"]);
  });
});

describe("limits", () => {
  const rules = readRules([...cfg({ enabled: "1", filetypeslist: ".ipynb", maxfilesubmissions: "2", maxsubmissionsizebytes: "100" }), { plugin: "file", subtype: "assignfeedback", name: "filetypeslist", value: ".zip" }]);
  it("come from the submission settings, not the feedback ones", () => expect(rules).toEqual({ types: [".ipynb"], maxFiles: 2, maxBytes: 100 }));
  it("0 means Moodle did not set one", () => expect(readRules(cfg({ maxfilesubmissions: "0", maxsubmissionsizebytes: "0" }))).toEqual({ types: null, maxFiles: undefined, maxBytes: undefined }));
  it("know whether a save is a draft or the submission itself", () => {
    expect([1, 0, undefined].map((d) => readRules([], d).drafts)).toEqual([true, false, undefined]);
  });
  it("stop what Moodle would drop", () => {
    expect(checkFiles([f("a.ipynb", "", 100), f("b.ipynb")], rules)).toEqual([]);
    expect(checkFiles([f("a.ipynb", "", 101)], rules)).toEqual([{ code: "size", name: "a.ipynb" }]);
    expect(checkFiles([f("a.ipynb"), f("b.ipynb"), f("c.pdf")], rules)).toEqual([{ code: "type", name: "c.pdf" }, { code: "count" }]);
  });
  it("one file per name, the newer one", () => expect(addFiles([f("a", "", 1), f("b")], [f("a", "", 2)]).map((x) => [x.name, x.size])).toEqual([["a", 2], ["b", 10]]));
});

describe("what Moodle really kept", () => {
  const st = (...n: string[]) => ({ lastattempt: { submission: { plugins: [{ type: "onlinetext" }, { type: "file", fileareas: [{ files: n.map((filename) => ({ filename })) }] }] } } });
  it("names the files that were left out", () => expect(missingFiles([f("a.ipynb"), f("b.zip")], keptFiles(st("a.ipynb")))).toEqual(["b.zip"]));
  it("a name Moodle cleaned is not a missing file", () => expect(missingFiles([f("it's.py")], keptFiles(st("its.py")))).toEqual([]));
  it("reads a team's submission", () => expect(keptFiles({ lastattempt: { submission: {}, teamsubmission: st("t.pdf").lastattempt.submission } })).toEqual([{ filename: "t.pdf" }]));
});

it("kinds and badges", () => {
  expect(["a.ipynb", "a.PPTX", "a.docx", "a.xlsx", "a.pdf", "a.py", "a.tar.gz", "a.png", "a.mat"].map((n) => [kindOfFile(n), badgeOf(n)])).toEqual([
    ["notebook", "Jupyter"], ["presentation", "PPTX"], ["document", "DOCX"], ["spreadsheet", "XLSX"], ["pdf", "PDF"], ["code", "PY"], ["archive", "TAR.GZ"], ["image", "PNG"], ["other", "MAT"]]);
  expect(badgeOf("Makefile")).toBe("");
});

describe("sending to Moodle", () => {
  const at = (answer: () => Response | Promise<Response>) => { const fetchImpl = vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => answer()); return { fetchImpl, c: new MoodleClient({ siteUrl: "https://m.example", token: "t", fetchImpl: fetchImpl as unknown as typeof fetch }) }; };
  it("a notebook with no type goes with its own name and bytes", async () => {
    const bytes = new Uint8Array([0, 255, 13, 10, 128, 7]), { c, fetchImpl } = at(() => Response.json([{ itemid: 9 }]));
    expect(await c.uploadDraft(new File([bytes], "תרגיל 1.ipynb"), 4)).toBe(9);
    const fd = fetchImpl.mock.calls[0][1]!.body as FormData, sent = fd.get("file_1") as File;
    expect(sent.name).toBe("תרגיל 1.ipynb"); expect(new Uint8Array(await sent.arrayBuffer())).toEqual(bytes); expect(fd.get("itemid")).toBe("4");
  });
  it("Moodle's own reason reaches the student", async () => {
    const no = (r: () => Response) => at(r).c.uploadDraft(new File(["x"], "a.zip"));
    await expect(no(() => Response.json([{ filename: "a.zip", errortype: "fileoversized", error: "File too large" }]))).rejects.toMatchObject({ message: "File too large", code: "fileoversized" });
    await expect(no(() => Response.json({ error: "Virus found", errorcode: "virusfound" }))).rejects.toMatchObject({ message: "Virus found" });
    await expect(no(() => new Response("<html>", { status: 413 }))).rejects.toMatchObject({ code: "http413" });
    await expect(no(() => { throw new TypeError("Failed to fetch"); })).rejects.toMatchObject({ code: "cors" });
  });
  it("a save Moodle refused with a warning is not a success", async () => {
    await expect(at(() => Response.json([{ item: "The due date has passed", itemid: 1, warningcode: "couldnotsavesubmission", message: "Could not save submission." }])).c.saveSubmission(1, { draftItemId: 3 })).rejects.toMatchObject({ message: "The due date has passed" });
    await expect(at(() => Response.json([{ item: "User id: 5, Assignment id: 1 Notices:Closed", warningcode: "couldnotsubmitforgrading", message: "x" }])).c.submitForGrading(1)).rejects.toMatchObject({ message: "Closed" });
    await expect(at(() => Response.json([])).c.saveSubmission(1, { draftItemId: 3 })).resolves.toBeUndefined();
  });
});
