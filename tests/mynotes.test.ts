import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { htmlToText, kindOfFile, matches, readSdocx, titleFromName, utf16Runs } from "../src/notes/myFiles";
import { matchCourse } from "../src/notes/folderLink";

const u16 = (s: string) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe("my notes files", () => {
  it("knows each kind", () => {
    expect(kindOfFile("שיעור 3.sdocx")).toBe("sdocx");
    expect(kindOfFile("a.PDF")).toBe("pdf");
    expect(kindOfFile("notes.md")).toBe("markdown");
    expect(kindOfFile("export.htm")).toBe("html");
    expect(kindOfFile("x.heic")).toBe("image");
    expect(kindOfFile("x.bin", "text/plain")).toBe("text");
    expect(kindOfFile("x.exe")).toBe("other");
  });
  it("turns an Apple Notes HTML export into lines", () => {
    const t = htmlToText("<html><head><style>p{}</style></head><body><h1>גרפים</h1><p>BFS &amp; DFS</p><ul><li>אחד</li><li>שתיים</li></ul><script>x()</script></body></html>");
    expect(t).toBe("גרפים\nBFS & DFS\n\n• אחד\n• שתיים");
    expect(t).not.toContain("x()");
  });
  it("titles and search", () => {
    expect(titleFromName("Lecture_3 - graphs.sdocx")).toBe("Lecture 3 - graphs");
    expect(matches({ name: "סיכום.pdf", text: "משפט הַגְּבוּל" }, "גבול")).toBe(true);
    expect(matches({ name: "a.pdf", text: "Dijkstra shortest path" }, "dijkstra path")).toBe(true);
    expect(matches({ name: "a.pdf", text: "x" }, "graph")).toBe(false);
  });
  it("finds UTF-16 text runs, Hebrew and English", () => {
    const b = new Uint8Array([0, 1, 2, ...u16("משפט רול"), 0, 0, 9, ...u16("Rolle theorem"), 0, 0, ...u16("ab"), 0, 0]);
    const runs = utf16Runs(b);
    expect(runs).toContain("משפט רול");
    expect(runs).toContain("Rolle theorem");
    expect(runs).not.toContain("ab");
  });
  it("reads pictures and text from a .sdocx, and flags unreadable ones", async () => {
    const zip = zipSync({ "media/img1.bin": PNG, "page1.page": new Uint8Array([7, 7, ...u16("אינטגרל לפי חלקים"), 0, 0]), "note.note": u16("ok") });
    const r = await readSdocx(zip);
    expect(r.images).toHaveLength(1);
    expect(r.text).toContain("אינטגרל לפי חלקים");
    expect(r.encrypted).toBe(false);
    const bad = await readSdocx(new Uint8Array([1, 2, 3, 4, 5]));
    expect(bad.encrypted).toBe(true);
  });
});

describe("linked folder → course", () => {
  const courses = [
    { id: "c1", fullname: "מבוא למדעי המחשב", shortname: "234114-2025A", courseCode: "234114" },
    { id: "c2", fullname: "Calculus 1M", shortname: "104012", alias: "חדו״א" },
    { id: "c3", fullname: "Data Structures 1", shortname: "234218" },
  ];
  it("matches by exact name, alias or course number", () => {
    expect(matchCourse("מבוא למדעי המחשב", courses)).toBe("c1");
    expect(matchCourse("234114 summaries", courses)).toBe("c1");
    expect(matchCourse("חדו״א", courses)).toBe("c2");
    expect(matchCourse("0104012", courses)).toBe("c2");
  });
  it("matches by words, and refuses weak guesses", () => {
    expect(matchCourse("data structures", courses)).toBe("c3");
    expect(matchCourse("Data_Structures-notes", courses)).toBe("c3");
    expect(matchCourse("Random stuff", courses)).toBeNull();
    expect(matchCourse("", courses)).toBeNull();
  });
});

describe("linked folder scan (simulated folder)", () => {
  it("imports matched subfolders, updates changed files, removes deleted ones", async () => {
    const { db, setKV } = await import("../src/db/db");
    const { scanFolder, MAP_KEY } = await import("../src/notes/folderLink");
    const file = (name: string, text: string, mod = 1) => ({ kind: "file", name, getFile: async () => new File([text], name, { type: "text/plain", lastModified: mod }) });
    const dir = (name: string, kids: unknown[]): unknown => ({ kind: "directory", name, values: async function* () { yield* kids; }, queryPermission: async () => "granted", requestPermission: async () => "granted" });
    let tree = dir("root", [dir("234114 מבוא", [file("a.md", "# שלום"), file("skip.exe", "x")]), dir("Random", [file("b.txt", "zz")]), dir("Mapped", [file("c.txt", "cc")]), file("loose.txt", "no folder")]);
    await setKV(MAP_KEY, { Mapped: "c2" });
    const courses = [{ id: "c1", fullname: "מבוא", courseCode: "234114" }, { id: "c2", fullname: "Calculus" }];
    let r = await scanFolder(courses, false, tree);
    expect(r).toMatchObject({ added: 2, updated: 0, removed: 0, unmatched: ["Random"] });
    expect((await db.myFiles.where("courseId").equals("c1").toArray())[0].text).toBe("# שלום");
    r = await scanFolder(courses, false, tree);
    expect(r).toMatchObject({ added: 0, updated: 0, removed: 0 });
    tree = dir("root", [dir("234114 מבוא", [file("a.md", "# שלום עולם", 2)])]);
    r = await scanFolder(courses, false, tree);
    expect(r).toMatchObject({ added: 0, updated: 1, removed: 1 });
    expect((await db.myFiles.toArray()).map((f) => f.text)).toEqual(["# שלום עולם"]);
  });
});
