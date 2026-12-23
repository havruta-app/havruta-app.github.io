// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import fs from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, isDeviceLocalKey, type PlannerItem } from "../src/db/db";
import { exportSnapshot } from "../src/db/snapshot";
import { goodRow, readHistograms, rowsFor } from "../src/campus/data";
import { draftFromItem, itemFromDraft } from "../src/planner/personal";
import { campusesFor, campusOf, loadPack } from "../src/campus/registry";
import { CAMPUS_IDS, COLLEGE_IDS, COLLEGE_SITES, type HistogramRow, type Histograms } from "../src/campus/types";
import { applyRefresh, courseFor, goodItems, mergePortal, portalAddress, portalStates, removePortalItems, savePortal, savePortalItems } from "../src/campus/portals";

const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
type Engine = { parse: (t: string, r: unknown, b: string) => { items?: { externalId: string; title: string; due: number; url: string | null }[]; error?: string }; safeLink: (h: string, b: string) => string | null };
type Portals = { PORTALS: Record<string, string[]>; selectorsOk: (x: unknown) => boolean; portalPage: (s: string, u: string) => string | null; readPage: (s: string, u: string, sig: undefined, f: typeof fetch) => Promise<unknown> };
let E: Engine, X: Portals;
const SEL = read("extension/selectors.json");
beforeAll(async () => {
  // @ts-expect-error a classic script without types
  await import("../extension/portal-engine.js");
  E = (globalThis as unknown as { HavrutaPortals: Engine }).HavrutaPortals;
  // @ts-expect-error plain JavaScript, shipped as it is
  X = await import("../extension/portals.js") as Portals;
});
const at = (iso: string) => Date.parse(iso) / 1000;

describe("campus packs", () => {
  it("belong only to their own students", () => {
    expect(campusOf("il-technion")).toBe("technion");
    expect(campusOf("il-openu")).toBe("openu");
    expect(campusOf("technion")).toBeNull();
    expect(campusOf("toString")).toBeNull();
    expect(campusesFor([{ institutionId: "il-tau" }, { institutionId: "il-tau" }, { institutionId: "us-x" }])).toEqual(["tau"]);
    expect(campusesFor([{}, { institutionId: "il-openu" }], true)).toEqual(["openu"]);
  });
  it("know a college by its Moodle's address, and only by its real domain", () => {
    const of = (u: string) => campusOf("custom", u);
    expect(of("https://moodle.ruppin.ac.il")).toBe("ruppin");
    expect(of("https://moodle2526.pac.ac.il/x")).toBe("peres");
    expect(of("https://moodle.haifa.ac.il")).toBe("haifa");
    for (const u of ["https://ruppin.ac.il.evil.com", "https://evil.com/moodle.ruppin.ac.il", "https://notruppin.ac.il", "https://moodle.example.edu", ""]) expect(of(u)).toBeNull();
  });
  it("cover the colleges: name, official site, and Havruta's own tools", async () => {
    for (const id of COLLEGE_IDS) {
      const p = await loadPack(id), site = p.campusShortcuts.find((s) => s.id === "site")!;
      expect(p.institutionId).toBe(id);
      expect(p.displayName.he && p.displayName.en).toBeTruthy();
      expect(site.url).toMatch(new RegExp(`^https://(www\\.)?${COLLEGE_SITES[id]}\\.ac\\.il/$`));
    }
  });
  it("are complete, https only, and match what the extension may read", async () => {
    for (const id of CAMPUS_IDS) {
      const p = await loadPack(id);
      expect(p.institutionId).toBe(id);
      expect(p.campusShortcuts.length).toBeGreaterThan(4);
      expect(new Set(p.campusShortcuts.map((s) => s.id)).size).toBe(p.campusShortcuts.length);
      for (const s of p.campusShortcuts) { expect(s.url).toMatch(/^(https:\/\/|#\/)/); expect(s.label.he && s.label.en).toBeTruthy(); }
      for (const e of p.externalPortals) expect(X.PORTALS[e.source]).toEqual(e.origins);
    }
  });
});

describe("histograms", () => {
  const h = (courses: Record<string, HistogramRow[]>): Histograms => ({ v: 1, id: "technion", source: { name: "x", url: "https://x.example", license: "" }, updatedAt: "", courses });
  const row = (sem: string, exam: HistogramRow[1] = "final"): HistogramRow => [sem, exam, 100, 90, 75, 78, 10, 100, 0];
  it("finds a Technion course by its old and new number", () => {
    const d = h({ "02340218": [row("2024a")] });
    expect(rowsFor(d, "234218")).toHaveLength(1);
    expect(rowsFor(d, "02340218")).toHaveLength(1);
    expect(rowsFor(h({ "234218": [row("2024a")] }), "02340218")).toHaveLength(1);
    expect(rowsFor(d, "999999")).toEqual([]);
    expect(rowsFor(d, "constructor")).toEqual([]);
  });
  it("puts the newest semester first and the final grade before the exams", () => {
    expect(rowsFor(h({ "02340218": [row("2024a", "a"), row("2024s"), row("2024b"), row("2025a"), row("2024a")] }), "234218").map((r) => r[0] + r[1])).toEqual(["2025afinal", "2024sfinal", "2024bfinal", "2024afinal", "2024aa"]);
  });
  it("drops broken rows and files", () => {
    expect(goodRow(["2024a", "final", 100, 120, 75, 78, 10, 100, 0])).toBe(false);
    expect(goodRow(["2024a", "final", 100, 90, 175, 78, 10, 100, 0])).toBe(false);
    expect(goodRow(["2024a", "final", 100, 90, 75, 78, 10, 100, [1, 2]])).toBe(false);
    expect(readHistograms({ v: 1, id: "tau", courses: {} }, "technion")).toBeNull();
    expect(readHistograms({ ...h({}), source: { name: "x", url: "javascript:alert(1)", license: "" } }, "technion")).toBeNull();
  });
  it("the published files are valid, with no semester from the future", () => {
    for (const id of ["technion", "tau"] as const) {
      const d = readHistograms(read(`public/campus-packs/${id}/histograms.json`), id)!;
      const rows = Object.values(d.courses).flat();
      expect(rows.length).toBeGreaterThan(1000);
      expect(rows.every(goodRow)).toBe(true);
      expect(rows.every((r) => Number(r[0].slice(0, 4)) <= new Date().getFullYear())).toBe(true);
    }
  });
});

describe("selector engine", () => {
  it("ships the same valid rules in the extension and on the site, with no way to run code", () => {
    expect(read("public/campus-packs/selectors.json")).toEqual(SEL);
    expect(X.selectorsOk(SEL)).toBe(true);
    for (const f of ["portal-engine.js", "portals.js", "background.js", "content.js", "session.js", "connect.js"]) expect(fs.readFileSync(`extension/${f}`, "utf8")).not.toMatch(/\beval\(|new Function|innerHTML|executeScript\(\{[^}]*func:\s*\(?0/);
  });
  it("refuses rules with other fields, slow patterns or missing systems", () => {
    const w = (p: object) => ({ ...SEL, portals: { ...SEL.portals, webwork: { ...SEL.portals.webwork, ...p } } });
    expect(X.selectorsOk(w({ origins: ["https://evil.example"] }))).toBe(false);
    expect(X.selectorsOk(w({ dates: ["(?<d>\\d+)+(?<m>\\d)(?<y>\\d)"] }))).toBe(false);
    expect(X.selectorsOk(w({ dates: ["(?<d>\\d"] }))).toBe(false);
    expect(X.selectorsOk(w({ rows: [] }))).toBe(false);
    expect(X.selectorsOk({ v: 1, portals: { webwork: SEL.portals.webwork } })).toBe(false);
    expect(X.selectorsOk(null)).toBe(false);
  });
  it("reads only the fixed addresses", async () => {
    expect(X.portalPage("webwork", "https://webwork.technion.ac.il/webwork2/a/")).toBeTruthy();
    for (const u of ["http://webwork.technion.ac.il/", "https://webwork.technion.ac.il.evil.example/", "https://moodle.technion.ac.il/", "javascript:1", "https://u:p@webwork.technion.ac.il/"]) expect(X.portalPage("webwork", u)).toBeNull();
    expect(X.portalPage("constructor", "https://webwork.technion.ac.il/")).toBeNull();
    const to = (url: string, status = 200) => X.readPage("webwork", "https://webwork.technion.ac.il/a", undefined, (async () => Object.defineProperty(new Response("x", { status }), "url", { value: url })) as typeof fetch);
    expect(await to("https://login.technion.ac.il/sso")).toEqual({ error: "LOGIN" });
    expect(await to("https://webwork.technion.ac.il/a", 403)).toEqual({ error: "LOGIN" });
    expect(await to("https://webwork.technion.ac.il/a")).toMatchObject({ text: "x" });
    // A redirect to a login site outside the permissions rejects the fetch.
    const sso = (type: string) => X.readPage("webwork", "https://webwork.technion.ac.il/a", undefined, (async (_u: string, o: RequestInit) => { if (o.redirect === "follow") throw new TypeError("Failed to fetch"); return { type }; }) as unknown as typeof fetch);
    expect(await sso("opaqueredirect")).toEqual({ error: "LOGIN" });
    await expect(sso("basic")).rejects.toThrow();
  });
  const base = "https://webwork.technion.ac.il/webwork2/104031/?user=dana&key=SECRET";
  it("reads WebWork sets, takes the due date, and strips the login from links", () => {
    const html = `<ul><li class="list-group-item"><a class="set-id-tooltip" href="/webwork2/104031/Set_6/?effectiveUser=dana&user=dana&key=SECRET">Set 6</a><div class="font-sm">Open, closes 01/14/2027 at 11:59pm IST.</div></li>
      <li class="list-group-item"><a class="set-id-tooltip" href="javascript:alert(1)">Set 7</a><div class="font-sm">Opened 01/01/2027 at 8:00am. Due 07/20/2027 at 12:00pm IDT.</div></li>
      <li class="list-group-item"><a class="set-id-tooltip" href="/x">Set 8</a><div>no date yet</div></li></ul>`;
    const { items } = E.parse(html, SEL.portals.webwork, base);
    expect(items!.map((i) => [i.title, i.due])).toEqual([["Set 6", at("2027-01-14T23:59:00+02:00")], ["Set 7", at("2027-07-20T12:00:00+03:00")]]);
    expect(items![0].url).toBe("https://webwork.technion.ac.il/webwork2/104031/Set_6/");
    expect(JSON.stringify(items)).not.toMatch(/SECRET|dana|javascript/);
  });
  it("reads a Hebrew table with day first, and an address keeps its id across dates", () => {
    const t = (d: string) => `<table><tr><th>תרגיל</th><th>הגשה</th></tr><tr><td>תרגיל 3 <script>window.bad=1</script></td><td>פורסם 01/12/2026, להגשה עד ${d}</td></tr></table>`;
    const a = E.parse(t("5/1/2027 23:55"), SEL.portals.webcourse, "https://webcourse.cs.technion.ac.il/234218/hw").items!, b = E.parse(t("12.1.27"), SEL.portals.webcourse, "https://webcourse.cs.technion.ac.il/234218/hw").items!;
    expect(a[0].due).toBe(at("2027-01-05T23:55:00+02:00"));
    expect(b[0].due).toBe(at("2027-01-12T23:59:00+02:00"));
    expect(a[0].externalId).toBe(b[0].externalId);
    expect((window as unknown as { bad?: number }).bad).toBeUndefined();
  });
  it("reads an ICS calendar, and skips dates that do not exist", () => {
    const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:hw2@x\r\nSUMMARY:HW 2\\, wet\r\nDTSTART:20270110T100000Z\r\nDTEND:20270110T215900Z\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:bad\r\nSUMMARY:Bad\r\nDTSTART;VALUE=DATE:20270231\r\nEND:VEVENT\r\nBEGIN:VTODO\r\nUID:t\r\nSUMMARY:Long\r\n  name\r\nDUE;TZID=Asia/Jerusalem:20270301T1200\r\nEND:VTODO\r\nEND:VCALENDAR";
    const { items } = E.parse(ics, SEL.portals.webcourse, "https://webcourse.cs.technion.ac.il/cal.ics");
    expect(items!.map((i) => [i.externalId, i.title, i.due])).toEqual([["hw2@x", "HW 2, wet", at("2027-01-10T21:59:00Z")], ["t", "Long name", at("2027-03-01T12:00:00+02:00")]]);
  });
  it("takes only deadlines: no publishing, opening or answer dates", () => {
    const li = (t: string) => E.parse(`<ul><li class="list-group-item"><a href="/a">HW</a> ${t}</li></ul>`, SEL.portals.webwork, base).items!.map((i) => i.due);
    expect(li("Will open on 01/05/2027 at 8:00am")).toEqual([]);
    expect(li("Closed. Answers available on 01/15/2027 at 8:00am")).toEqual([]);
    const he = (t: string) => E.parse(`<ul><li><a href="/w">x</a> ${t}</li></ul>`, SEL.portals["bgu-portal"], "https://bgu4u.bgu.ac.il/x").items!.map((i) => i.due);
    expect(he("חדשות הספרייה, פורסם 1/12/2026")).toEqual([]);
    expect(he("מועד פרסום הציונים 1/12/2026")).toEqual([]);
    expect(he("תרגיל 1, להגשה עד 20/1/2027 בשעה 24:00")).toEqual([at("2027-01-20T23:59:00+02:00")]);
    const table = `<table><tr><th>שם</th><th>פורסם</th><th>מועד הגשה</th></tr><tr><td>הגשה 2</td><td>3.4.27</td><td>13.4.27</td></tr><tr><td>הגשה 3</td><td>3.4.27</td><td>טרם נקבע</td></tr></table>`;
    expect(E.parse(table, SEL.portals["bgu-portal"], "https://bgu4u.bgu.ac.il/x").items!.map((i) => [i.title, i.due])).toEqual([["הגשה 2", at("2027-04-13T23:59:00+03:00")]]);
  });
  it("takes the first deadline, not a late or grading date after it", () => {
    const one = (t: string) => E.parse(`<ul><li><a href="/w">x</a> ${t}</li></ul>`, SEL.portals["bgu-portal"], "https://bgu4u.bgu.ac.il/x").items!.map((i) => i.due);
    const want = at("2027-01-05T23:59:00+02:00");
    expect(one("Due 5/1/2027, late submission until 12/1/2027")).toEqual([want]);
    expect(one("Late submission until 12/1/2027. Due 5/1/2027")).toEqual([want]);
    expect(one("להגשה עד 5/1/2027. ציונים עד 20/1/2027")).toEqual([want]);
    expect(one("ציונים עד 20/1/2027")).toEqual([]);
  });
  it("names tasks by the task when the link is a submit button, and finds the right date column", () => {
    const rows = (n: number) => `<table><tr><th>Task</th><th>Submission</th><th>Due date</th></tr>${Array.from({ length: n }, (_, i) => `<tr><td>HW${i + 1}</td><td><a href="/submit">Submit</a></td><td>${i + 5}/1/2027</td></tr>`).join("")}</table>`;
    const read = (n: number) => E.parse(rows(n), SEL.portals["bgu-portal"], "https://bgu4u.bgu.ac.il/x").items!;
    expect(read(2).map((i) => i.title)).toEqual(["HW1", "HW2"]);
    expect(read(1)[0].externalId).toBe(read(2)[0].externalId);
  });
  it("keeps tasks with different addresses apart, and removes session keys from links", () => {
    const rows = (a: string, b: string) => E.parse(`<table><tr><td><a href="${a}">Homework 1</a></td><td>due 5/1/2027</td></tr><tr><td><a href="${b}">Homework 1</a></td><td>due 6/1/2027</td></tr></table>`, SEL.portals["tau-portal"], "https://my.tau.ac.il/x").items!;
    expect(rows("/hw.aspx?course=1&id=5", "/hw.aspx?course=2&id=9").map((i) => i.url)).toEqual(["https://my.tau.ac.il/hw.aspx?course=1&id=5", "https://my.tau.ac.il/hw.aspx?course=2&id=9"]);
    const s = rows("/x;jsessionid=ABC?a=1&id=123456789", "/y?PHPSESSID=ABC");
    expect(JSON.stringify(s)).not.toMatch(/ABC|123456789/);
  });
  it("ignores alarms and weekly events in a calendar", () => {
    const ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:HW\nDUE:20270110T100000Z\nBEGIN:VALARM\nSUMMARY:Reminder\nEND:VALARM\nEND:VEVENT\nBEGIN:VEVENT\nUID:2\nSUMMARY:Lecture\nDTSTART:20270110T100000Z\nRRULE:FREQ=WEEKLY\nEND:VEVENT\nEND:VCALENDAR";
    expect(E.parse(ics, SEL.portals.webcourse, "https://webcourse.cs.technion.ac.il/c").items!.map((i) => i.title)).toEqual(["HW"]);
  });
  it("says a login page is a login page", () => {
    expect(E.parse('<form><input type="password"></form>', SEL.portals.webwork, base)).toEqual({ error: "LOGIN" });
    expect(E.parse("<p>hello</p>", SEL.portals.webwork, base)).toEqual({ items: [] });
  });
});

describe("portal tasks", () => {
  beforeEach(async () => { await db.plannerItems.clear(); });
  const item = { externalId: "a", title: "HW 1", due: 1800000000, url: "https://webwork.technion.ac.il/a" };
  it("checks an address and everything that comes back", () => {
    const p = { origins: ["https://webwork.technion.ac.il"] };
    expect(portalAddress(p, "webwork.technion.ac.il/webwork2/x")).toBe("https://webwork.technion.ac.il/webwork2/x");
    expect(portalAddress(p, "https://webwork.technion.ac.il/c/?user=1&key=SECRET")).toBe("https://webwork.technion.ac.il/c/");
    for (const x of ["https://evil.example", "javascript:alert(1)", ""]) expect(portalAddress(p, x)).toBeNull();
    expect(goodItems([item, { ...item, url: "javascript:1" }, { ...item, due: "x" }, null, { title: 1 }], p.origins)).toEqual([item, { ...item, url: undefined }]);
  });
  it("adds a task once, follows a new date, and keeps what the student did", () => {
    const [row] = mergePortal("webwork", [item, item], [], [], 1);
    expect(row).toMatchObject({ id: "portal:webwork:a", source: "webwork", externalId: "a", status: "todo" });
    const mine: PlannerItem = { ...row, status: "doing", checklist: [{ id: "1", text: "q1", done: true }] };
    expect(mergePortal("webwork", [item], [mine], [])).toEqual([]);
    expect(mergePortal("webwork", [{ ...item, due: 1800086400 }], [mine], [], 5)[0]).toMatchObject({ due: 1800086400, status: "doing", checklist: mine.checklist, updatedAt: 5 });
    expect(mergePortal("webwork", [{ ...item, due: 1 }], [{ ...mine, deleted: true }], [])).toEqual([]);
  });
  it("does not move back a date the student moved, and moves it when the university does", () => {
    const [row] = mergePortal("webwork", [item], [], [], 1), mine = { ...row, due: item.due - 86400, endAt: item.due - 82800, title: "שלי" };
    expect(mergePortal("webwork", [item], [mine], [])).toEqual([]);
    const [m] = mergePortal("webwork", [{ ...item, due: item.due + 9 * 86400 }], [mine], []);
    expect(m).toMatchObject({ due: item.due + 9 * 86400, title: "שלי" });
    expect(m.endAt).toBeUndefined();
  });
  it("survives the calendar's edit dialog", () => {
    const [row] = mergePortal("webwork", [item], [], [], 1);
    const mine = itemFromDraft({ ...draftFromItem({ ...row, tags: ["x"] }), title: "mine" }, { ...row, tags: ["x"] });
    expect(mine).toMatchObject({ title: "mine", source: "webwork", externalId: "a", portal: row.portal, tags: ["x"] });
    expect(mergePortal("webwork", [item], [mine], [])).toEqual([]);
  });
  it("a task renamed at the university stays the same task", () => {
    const [row] = mergePortal("webwork", [item], [], [], 1), next = { ...item, externalId: "a2", title: "HW 1 (updated)" };
    const [m] = mergePortal("webwork", [next], [{ ...row, status: "done" }], []);
    expect(m).toMatchObject({ id: row.id, externalId: "a2", title: "HW 1 (updated)", status: "done" });
    expect(mergePortal("webwork", [next], [m], [])).toEqual([]);
  });
  it("a refresh leaves out what the student left out, and does nothing after a disconnect", async () => {
    await savePortal("webwork", { pages: [], skip: ["b"] });
    expect(await applyRefresh("webwork", { items: [item, { ...item, externalId: "b", url: undefined }], missed: null })).toBe(1);
    const { lastSync } = (await portalStates()).webwork!;
    await applyRefresh("webwork", { items: [item], missed: "login" });
    expect((await portalStates()).webwork!.lastSync).toBe(lastSync);
    await savePortal("webwork", null);
    expect(await applyRefresh("webwork", { items: [{ ...item, externalId: "c" }], missed: null })).toBeNull();
    expect(await db.plannerItems.count()).toBe(1);
  });
  it("tasks removed by disconnecting come back when connected again; tasks the student deleted do not", async () => {
    await savePortalItems("webwork", [item, { ...item, externalId: "b" }]);
    await db.plannerItems.update("portal:webwork:b", { deleted: true });
    await removePortalItems("webwork");
    expect(await savePortalItems("webwork", [item, { ...item, externalId: "b" }])).toBe(1);
    expect((await db.plannerItems.toArray()).filter((p) => !p.deleted).map((p) => p.id)).toEqual(["portal:webwork:a"]);
  });
  it("goes into the backup, and only open tasks leave on disconnect", async () => {
    await savePortalItems("webwork", [item, { ...item, externalId: "b" }]);
    await savePortalItems("webcourse", [item]);
    await db.plannerItems.update("portal:webwork:b", { status: "done" });
    expect((await exportSnapshot()).plannerItems.map((p) => p.source).sort()).toEqual(["webcourse", "webwork", "webwork"]);
    expect(isDeviceLocalKey("campus.portals")).toBe(true);
    await removePortalItems("webwork");
    expect((await db.plannerItems.toArray()).filter((p) => !p.deleted).map((p) => p.id).sort()).toEqual(["portal:webcourse:a", "portal:webwork:b"]);
  });
  it("links a task to its course by number, never by a guess", () => {
    const cs = [{ id: "1", courseCode: "02340218", shortname: "" }, { id: "2", courseCode: "01040031", shortname: "" }];
    expect(courseFor({ ...item, url: "https://webcourse.cs.technion.ac.il/234218/hw" }, cs)).toBe("1");
    expect(courseFor({ ...item, title: "0368-2160 HW" }, [{ id: "t", courseCode: "03682160", shortname: "" }])).toBe("t");
    expect(courseFor({ ...item, title: "1234218" }, cs)).toBeUndefined();
    expect(courseFor(item, cs)).toBeUndefined();
  });
});
