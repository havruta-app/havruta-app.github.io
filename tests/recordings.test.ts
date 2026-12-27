import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { courseToolsUrl, findRecordings, panoptoFromBlocks, setLearned, videoHost } from "../src/moodle/recordings";

const site = "https://moodle26.technion.ac.il";
describe("lecture recordings", () => {
  it("finds Panopto activities and links in course sections", () => {
    const sections = [
      { name: "כללי", modules: [
        { id: 1, name: "Panopto", modname: "lti", url: `${site}/mod/lti/view.php?id=1` },
        { id: 2, name: "הקלטות ההרצאות", modname: "url", url: `${site}/mod/url/view.php?id=2`, files: [{ fileurl: "https://technion.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=abc" }] },
        { id: 3, name: "הרצאה 1", modname: "resource", url: `${site}/mod/resource/view.php?id=3`, files: [{ fileurl: `${site}/webservice/pluginfile.php/1/lec1.pdf` }] },
        { id: 4, name: "Zoom recordings", modname: "url", url: `${site}/mod/url/view.php?id=4`, files: [{ fileurl: "https://zoom.us/rec/share/xyz" }] },
        { id: 5, name: "סילבוס", modname: "page", url: `${site}/mod/page/view.php?id=5` },
        { id: 6, name: "Lecture videos", modname: "panopto", url: `${site}/mod/panopto/view.php?id=6` },
        { id: 7, name: "bad", modname: "lti", url: "javascript:alert(1)" },
      ] },
    ];
    const r = findRecordings(sections);
    expect(r.map((x) => [x.id, x.direct, x.panopto])).toEqual([["m1", false, true], ["m2", true, true], ["m4", true, false], ["m6", false, true]]);
    expect(r[0].href).toBe(`${site}/mod/lti/view.php?id=1`); // LTI goes through Moodle
    expect(r[1].href).toContain("panopto.eu"); // a URL resource opens Panopto directly
    expect(r[0].section).toBe("כללי");
  });
  it("reads the Panopto block and its links", () => {
    const blocks = [
      { name: "calendar_upcoming" },
      { name: "panopto", contents: { title: "Panopto", content: '<a href="https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=1&amp;view=0">Course <b>recordings</b></a> <a href="javascript:x">no</a> <a href="https://example.com">other</a>' } },
    ];
    const b = panoptoFromBlocks(blocks);
    expect(b.hasBlock).toBe(true);
    expect(b.links).toEqual([{ title: "Course recordings", href: "https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx?folderID=1&view=0" }]);
    expect(panoptoFromBlocks([{ name: "html" }])).toEqual({ hasBlock: false, links: [] });
    expect(panoptoFromBlocks([{ name: "panopto" }])).toEqual({ hasBlock: true, links: [] });
  });
  it("builds the course tools page address", () => {
    expect(courseToolsUrl("https://moodle.tau.ac.il/2026/", 42)).toBe("https://moodle.tau.ac.il/2026/mod/lti/coursetools.php?id=42");
  });
});

describe("other video hosts", () => {
  it("finds Zoom, Haifa mwzoom, Kaltura, YouTube and video files", () => {
    const sections = [{ name: "שבוע 1", modules: [
      { id: 10, name: "הקלטות זום", modname: "url", url: `${site}/mod/url/view.php?id=10`, files: [{ fileurl: "https://mwzoom13.haifa.ac.il/course/view.php?id=55" }] },
      { id: 11, name: "הרצאה מוקלטת", modname: "kalvidres", url: `${site}/mod/kalvidres/view.php?id=11` },
      { id: 12, name: "Intro video", modname: "url", url: `${site}/mod/url/view.php?id=12`, files: [{ fileurl: "https://youtu.be/abc" }] },
      { id: 13, name: "תרגול 2", modname: "resource", url: `${site}/mod/resource/view.php?id=13`, files: [{ fileurl: `${site}/webservice/pluginfile.php/1/t2.mp4`, mimetype: "video/mp4", filename: "t2.mp4" }] },
      { id: 14, name: "שיעור חי", modname: "zoom", url: `${site}/mod/zoom/view.php?id=14` },
      { id: 15, name: "Wikipedia", modname: "url", url: `${site}/mod/url/view.php?id=15`, files: [{ fileurl: "https://en.wikipedia.org/wiki/Fourier" }] },
      { id: 16, name: "Slides", modname: "resource", url: `${site}/mod/resource/view.php?id=16`, files: [{ fileurl: `${site}/webservice/pluginfile.php/1/s.pdf`, mimetype: "application/pdf", filename: "s.pdf" }] },
    ] }];
    const r = findRecordings(sections);
    expect(r.map((x) => [x.id, x.host, x.direct])).toEqual([["m10", "Zoom", true], ["m11", "Kaltura", false], ["m12", "YouTube", true], ["m13", "video", false]]);
    expect(r[0].href).toBe("https://mwzoom13.haifa.ac.il/course/view.php?id=55");
    expect(r[3].href).toBe(`${site}/mod/resource/view.php?id=13`); // files open through Moodle, never with the token
  });
  it("names hosts by address", () => {
    expect(videoHost("https://mwzoom.haifa.ac.il/x")).toBe("Zoom");
    expect(videoHost("https://us02web.zoom.us/rec/share/q")).toBe("Zoom");
    expect(videoHost("https://zoom.us/j/123")).toBeUndefined(); // a meeting, not a recording
    expect(videoHost("https://tau.sharepoint.com/sites/x/_layouts/15/stream.aspx?id=1")).toBe("Stream");
    expect(videoHost("https://example.com")).toBeUndefined();
  });
});

import { panoptoPortals } from "../src/moodle/recordings";
describe("video portal from course links", () => {
  it("finds the Panopto site used most, https only, ignoring other hosts", () => {
    expect(panoptoPortals([
      "https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=1",
      "https://tau.cloud.panopto.eu/Panopto/Pages/Sessions/List.aspx#folderID=2",
      "https://other.hosted.panopto.com/x",
      "http://insecure.panopto.com/y",
      "https://www.youtube.com/watch?v=x",
      "not a url",
    ])).toEqual(["https://tau.cloud.panopto.eu", "https://other.hosted.panopto.com"]);
  });
});

describe("recordings the student marked", () => {
  const link = (id: number, name: string, url: string) => ({ id, name, modname: "url", url: `https://moodle.x.ac.il/mod/url/view.php?id=${id}`, files: [{ fileurl: url }] });
  it("one marked link teaches its site; a site that holds everything teaches only the link", async () => {
    const { lessonOf } = await import("../src/moodle/recordingHosts");
    const a = link(1, "Week 1", "https://content.dept.ac.il/w/1"), b = link(2, "Week 2", "https://content.dept.ac.il/w/2"), c = link(3, "Sheet", "https://drive.google.com/file/d/3");
    const secs = [{ name: "S", modules: [a, b, c] }];
    expect(findRecordings(secs)).toHaveLength(0);
    expect(lessonOf(a, [])).toEqual({ host: "content.dept.ac.il", link: "https://content.dept.ac.il/w/1" });
    expect(lessonOf(c, [])!.host).toBeUndefined();
    expect(lessonOf({ id: 4, name: "Tool", modname: "lti", url: "https://moodle.x.ac.il/mod/lti/view.php?id=4" }, ["moodle.x.ac.il"])!.host).toBeUndefined();
    setLearned({ hosts: ["content.dept.ac.il"], links: [] });
    expect(findRecordings(secs).map((r) => [r.id, r.host, r.direct])).toEqual([["m1", "content.dept.ac.il", true], ["m2", "content.dept.ac.il", true]]);
    setLearned({ hosts: [], links: [] });
  });
});
