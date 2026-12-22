import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs tools without types
import { combine } from "../tools/lib/timetable.mjs";
// @ts-expect-error plain .mjs tools without types
import { parseResults, parseSemesters, scrub, toCourses } from "../tools/fetch-openu.mjs";
// @ts-expect-error plain .mjs tools without types
import { toPlanCourses } from "../tools/fetch-huji.mjs";
import { parseShareSem, shareSem, staticSourceOfSite } from "../src/schedule/static";
import { decodePlan, encodePlan } from "../src/schedule/model";

describe("collector helpers", () => {
  it("combines one part per type", () => {
    const L = (type: string, day: number) => ({ type, day, start: 600, end: 700 });
    const g = combine([{ type: "שיעור", id: "1", lessons: [L("שיעור", 0)] }, { type: "תרגיל", id: "11", lessons: [L("תרגיל", 1)] }, { type: "תרגיל", id: "12", lessons: [L("תרגיל", 2)] }, { type: "תרגיל", id: "13", lessons: [] }]);
    expect(g.map((x: { id: string }) => x.id)).toEqual(["1+11", "1+12"]);
  });
});

describe("Hebrew University collector", () => {
  const course = { id: 1, code: "80131", name: { he: "חשבון אינפיניטסימלי (1)" }, academicPoints: 7, departmentName: { he: "מתמטיקה" }, coursePeriod: 1 };
  const sess = (day: number, from: string, to: string) => {
    const m = (s: string) => (+s.slice(0, 2) * 60 + +s.slice(3)) * 60000;
    return { dayOfWeek: day, startTime: m(from), endTime: m(to), period: 1, room: { name: { he: "קנדה" } }, teachers: [{ name: { he: "נועה ניצן" } }] };
  };
  it("turns groups and sessions into a timetable course", () => {
    const out = toPlanCourses(course, [
      { code: "1-01", period: 1, studySessionTypeName: { he: "שעור" }, studySessions: [sess(1, "10:00", "11:45")] },
      { code: "2-01", period: 1, studySessionTypeName: { he: "תרגיל" }, studySessions: [sess(2, "16:00", "17:45")] },
      { code: "2-02", period: 1, studySessionTypeName: { he: "תרגיל" }, studySessions: [sess(1, "12:00", "13:45")] },
    ]);
    const c = out.get(1);
    expect(c).toMatchObject({ code: "80131", points: 7, faculty: "מתמטיקה" });
    expect(c.groups.map((g: { id: string }) => g.id)).toEqual(["1-01+2-01", "1-01+2-02"]);
    expect(c.groups[0].lessons[0]).toEqual({ type: "שעור", day: 1, start: 600, end: 705, where: "קנדה", who: "נועה ניצן" });
  });
  it("puts a yearly course in both semesters", () => {
    expect([...toPlanCourses({ ...course, coursePeriod: 7 }, []).keys()]).toEqual([1, 2]);
  });
  it("share links name the institution", () => {
    expect(shareSem("huji", "2027.1")).toBe("huji:2027.1");
    expect(parseShareSem("2026.1")).toEqual({ src: "haifa", sem: "2026.1" });
    expect(parseShareSem("huji:2027.2")).toEqual({ src: "huji", sem: "2027.2" });
    expect(parseShareSem("evil:2027.2")).toBeNull();
    expect(decodePlan(encodePlan({ sem: "huji:2027.1", picks: { "80131": "1-01+2-01" } }))).toEqual({ sem: "huji:2027.1", picks: { "80131": "1-01+2-01" } });
  });
});

// @ts-expect-error plain .mjs tools without types
import { parseCourse as parseFirefly, parseList, parseSearchPage } from "../tools/fetch-firefly.mjs";
import { readFileSync } from "node:fs";
describe("Firefly course guide collector", () => {
  it("reads a real course page: a lecture and two tutorials", () => {
    const html = readFileSync(new URL("./fixtures/firefly-course.html", import.meta.url), "utf8");
    const parts = parseFirefly(html).get(2);
    expect(parts.map((p: { type: string; id: string }) => `${p.type} ${p.id}`)).toEqual(["שיעור 11112301", "תרגיל 11112302", "תרגיל 11112303"]);
    expect(parts[0].lessons[0]).toEqual({ type: "שיעור", day: 4, start: 675, end: 825, where: "ווסטון 031", who: "פרופ' בק נילי" });
    expect(combine(parts).map((g: { id: string }) => g.id)).toEqual(["11112301+11112302", "11112301+11112303"]);
  });
  it("gives repeated group numbers their own id", () => {
    const block = (type: string) => `קורס מסוג ${type}/ציון <div>קבוצה : 2712001</div><div class="col">סמסטר</div><div class="col">יום בשבוע</div><div class="col">שעת התחלה</div><div class="col">שעת סיום</div><div class="col">מרצה</div><div class="col">חדר לימוד</div><div class="col"> א</div><div class="col"> יום שני</div><div class="col">08:30</div><div class="col">10:30</div><div class="col">x</div><div class="col">303</div>`;
    expect(parseFirefly(block("הרצאה") + block("תרגיל") + block("תרגיל")).get(1).map((p: { id: string }) => p.id)).toEqual(["2712001", "2712001-2", "2712001-3"]);
  });
  it("skips courses not taught this year", () => {
    const row = (code: string, name: string, st: string) => `<div class="col">${code}</div><div class="col">${name}</div><div class="col">${st}</div>`;
    expect(parseList(row("111123", "מבוא להסתברות", "נלמד") + row("111124", "ישן", "לא נלמד"))).toEqual([{ code: "111123", name: "מבוא להסתברות" }]);
  });
});

describe("Open University", () => {
  const row = (code: string, sem: string, center: string, num: string, days: string, hours: string, note = "") => `<tr CourseID='${code}' class='even' semester='${sem}' InstructorID='012345678' IND_Pirsum='כ'><td><i title='<b>${note}</b>'></i></td><td><input type="checkbox"></td><td><a href='x'>${code}</a></td><td><a>אינפי &quot;א&quot;</a></td><td>${center}</td><td>הנחיה מקוונת</td><td>${num}</td><td>מוגברת</td><td>זום</td><td>${days}</td><td>${hours}</td><td>${sem}</td><td></td></tr>`;
  const html = `<span>נמצאו 2,177 קב' לימוד</span><table>${row("20406", "2027ב", "780", "81", "ב", "21:00-18:00")}${row("20406", "2027ב", "780", "82", "ב ה", "20:00-18:00")}${row("20406", "2027ב", "199", "40", "ו", "11:00-08:00", "אפשרית אך ורק לסטודנטים הלומדים במוסד/מכללה")}${row("11236", "2027א3", "014", "01", "", "")}</table>`;
  it("reads groups, hours and semesters", () => {
    const { total, rows } = parseResults(html, "2027ב");
    expect(total).toBe(2177);
    const [c] = toCourses(rows);
    expect(c.name).toBe('אינפי "א"');
    expect(c.groups.map((g: { id: string }) => g.id)).toEqual(["780-81", "780-82"]);
    expect(c.groups[0].lessons).toEqual([{ type: "הנחיה", day: 1, start: 1080, end: 1260, where: "הנחיה מקוונת · זום · הנחיה מוגברת" }]);
    expect(c.groups[1].lessons.map((l: { day: number }) => l.day)).toEqual([1, 4]);
    expect(parseSemesters(`<select name="ctl00$lstSemester"><option value="-1">x</option><option value="2027ב">אביב תשפ&quot;ז ב2027</option><option value="2027">שנתי</option></select>`)).toEqual([{ value: "2027ב", id: "2027.2", label: 'אביב תשפ"ז' }]);
  });
  it("never keeps the instructors' ID numbers", () => {
    expect(scrub(html)).not.toMatch(/InstructorID|012345678/);
    expect(JSON.stringify(parseResults(html, "2027ב"))).not.toContain("012345678");
  });
});

describe("Firefly colleges that hide the group number (Colman)", () => {
  it("takes it from the details button and tidies the type", () => {
    const block = (type: string, args: string, day: string, from: string, to: string) => `קורס מסוג ${type} &nbsp; מרצה הקורס : כהן <button data-progname="S_CourseDetails" data-arguments="${args}">פרטים נוספים</button>${["סמסטר", "יום בשבוע", "שעת התחלה ", "שעת סיום", "מרצה", "חדר לימוד", "&nbsp;א", `&nbsp;${day}`, from, to, "כהן", "69"].map((x) => `<div class="col">${x}</div>`).join("")}`;
    const m = parseFirefly(block("שעור", "-N511601,-N1,-N1,-N227105201,-N", "יום שני", "10:00", "12:30") + block("סופי-תירגול", "-N511601,-N1,-N1,-N227105201,-N2", "יום שישי", "09:15", "11:45"));
    expect(m.get(1).map((p: { id: string; type: string; lessons: { day: number }[] }) => [p.id, p.type, p.lessons[0].day])).toEqual([["227105201", "שיעור", 1], ["227105201.2", "תרגול", 5]]);
  });
});

it("finds the catalog of a college added as another Moodle site", () => {
  expect(staticSourceOfSite("https://moodle.braude.ac.il/")).toBe("braude");
  expect(staticSourceOfSite("https://opal.openu.ac.il/course")).toBe("openu");
  expect(staticSourceOfSite("https://moodle.example.ac.il")).toBeNull();
  expect(staticSourceOfSite("x")).toBeNull();
  const link = { sem: "colman:2027.1", picks: { "511601": "227181351.2+227105201" } };
  expect(decodePlan(encodePlan(link))).toEqual(link);
});

it("Firefly: never keeps an unexplained number from the details button, and reads the years on offer", () => {
  const page = (n: string) => `קורס מסוג ציון סופי &nbsp; מרצה הקורס : כהן <button data-progname="S_CourseDetails" data-arguments="-N7495,-N1,-N1,-N${n},-N10">פרטים נוספים</button>${["סמסטר", "יום בשבוע", "שעת התחלה ", "שעת סיום", "מרצה", "חדר לימוד", "&nbsp;1", "&nbsp;יום שני", "10:00", "12:30", "כהן", "69"].map((x) => `<div class="col">${x}</div>`).join("")}`;
  const own = parseFirefly(page("12345678")).get(1);
  expect(own[0]).toMatchObject({ type: "שיעור", lessons: [{ day: 1, start: 600, end: 750 }] });
  expect(own[0].id).toMatch(/^x[0-9a-f]{8}$/);
  expect(JSON.stringify(own)).not.toContain("12345678");
  expect(parseFirefly(page("87654321")).get(1)[0].id).toBe(own[0].id);
  expect(parseFirefly(page("227113501")).get(1)[0].id).toBe("227113501.10");
  const s = parseSearchPage(`<h2>חיפוש קורסים במערכת תשע"ה</h2><select name="ChangeYear"><option value="" disabled>בחירת שנה</option><option selected value="2027">2027 - תשפ"ז</option></select>`);
  expect(s.years).toEqual([{ year: 2027, label: 'תשפ"ז' }]);
  expect(s.year).toBe('תשע"ה');
});
