/**
 * Sample data for demo mode, written only into the demo database. Technion-style course codes,
 * assignments around today, a reserve-duty extension, grades with two exam sittings, feed posts
 * with math and code, a past exam and a few flashcards. The people in it are invented.
 */
import { boardKey } from "../social/boardKey";
import { CHANGES_KEY, type Change } from "../moodle/diffEngine";
import { db, setKV, type Assignment, type Course, type Grade, type Post } from "../db/db";
import { vault } from "../crypto/vault";
import { newCard } from "../study/srs";
import { OVERRIDES_KEY } from "../reminders";
import { demoDocs } from "./chat";
import { DEMO_BASKET } from "./catalog";
import { DEMO_DB, demoPin, demoPreset, hasDemoPin, isDemo } from "./mode";

const ACC = "demo-technion:1";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const fakeKey = (n: number) => n.toString(16).padStart(2, "0").repeat(32);

/** The study group that waits in demo mode. */
export const DEMO_GROUP = "demo-group-ds";

export const DEMO_COURSES = [
  { n: 1, code: "02340218", he: "מבני נתונים 1", en: "Data Structures 1", icon: "💻" },
  { n: 2, code: "00440131", he: "אותות ומערכות", en: "Signals and Systems", icon: "📡" },
  { n: 3, code: "01040022", he: 'חדו"א 2מ׳', en: "Calculus 2M", icon: "📐" },
  { n: 4, code: "01140071", he: "פיזיקה 1", en: "Physics 1", icon: "🧲" },
  { n: 5, code: "02340114", he: "מבוא למדעי המחשב מ׳", en: "Intro to Computer Science M", icon: "🖥️", staff: true },
];

/** Opens the demo vault (creating it and the data the first time). Called before the first render. */
export async function startDemo(lang: string): Promise<void> {
  const fresh = !hasDemoPin(); // a new demo: what an earlier one left has a PIN nobody knows any more
  const pin = demoPin();
  if (await vault.exists()) {
    try { if (fresh) throw new Error("FRESH"); await vault.unlock(pin); return; } catch {
      // Left by a demo tab that was closed: its throwaway PIN went with it. Start over instead of asking for a password nobody has.
      if (!isDemo() || db.name !== DEMO_DB) throw new Error("NOT_DEMO"); // never touch the real database
      await db.transaction("rw", db.tables, () => Promise.all(db.tables.map((x) => x.clear())));
    }
  }
  await vault.create(pin);
  const l = lang === "en" ? "en" : "he";
  const preset = demoPreset();
  if (preset === "empty") { await setKV("settings.displayName", l === "he" ? "נועה (הדגמה)" : "Noa (demo)"); return; }
  await seed(l);
  if (preset === "stress") await stress(l);
}

/** ?demo=stress: long names in both languages, many assignments, partial grades, a crowded week. For layout tests. */
async function stress(lang: "he" | "en") {
  const t = now();
  const he = lang === "he";
  const long = he
    ? "מבוא לתורת האותות האקראיים, תהליכים סטוכסטיים ויישומיהם בהנדסת חשמל ומחשבים (מתקדם)"
    : "Introduction to the Theory of Random Signals, Stochastic Processes and Their Applications in Electrical and Computer Engineering (Advanced)";
  const id = `${ACC}:9`;
  await db.courses.put({ id, accountId: ACC, moodleId: 9, shortname: "00460733.200", fullname: long, courseHash: "demo-00460733-2026a", courseKey: "demo-00460733",
    courseCode: "00460733", role: "student", semester: "2026a", lastSync: Date.now() });
  const names = he
    ? ["תרגיל בית מס׳ 7 – פונקציית אוטוקורלציה וצפיפות הספק ספקטרלית של תהליך סטציונרי במובן הרחב", "גיליון", "מעבדה", "בוחן"]
    : ["Homework No. 7 – autocorrelation function and power spectral density of a wide-sense stationary process", "Sheet", "Lab", "Quiz"];
  const many: Assignment[] = Array.from({ length: 24 }, (_, k) => ({
    id: `${id}:${700 + k}`, courseId: id, assignId: 700 + k, cmid: 1700 + k, intro: "",
    name: k === 0 ? names[0] : `${names[1 + (k % 3)]} ${k}`, duedate: t + Math.round((k - 4) * 0.7 * DAY), submissionStatus: k % 5 === 0 ? "submitted" : undefined,
  }));
  await db.assignments.bulkPut(many);
  await db.deadlines.bulkPut(many.filter((x) => !x.submissionStatus).map((x) => ({ id: `${ACC}:event:${x.assignId}`, courseId: id, name: x.name, due: x.duedate, modulename: "assign", instance: x.assignId })));
  await db.grades.bulkPut([
    { id: `${id}:1`, courseId: id, itemId: 1, name: names[0], itemtype: "mod", itemmodule: "assign", weight: 0.5, raw: 100, min: 0, max: 100, graded: t - DAY },
    { id: `${id}:2`, courseId: id, itemId: 2, name: he ? "מבחן סופי" : "Final exam", itemtype: "mod", itemmodule: "assign", weight: 0.5, raw: null, min: 0, max: 100 },
  ]);
  const at = (d: number, h: number) => (Math.floor(t / DAY) * DAY + d * DAY + h * 3600) * 1000;
  await db.plannerItems.bulkPut(Array.from({ length: 14 }, (_, k) => ({
    id: `demo-stress-${k}`, kind: k % 3 === 0 ? "meeting" : "task", title: k % 2 ? long : `${names[1]} ${k}`, courseId: id,
    due: at(k % 4, 8 + (k % 10)), allDay: false, checklist: [], status: "todo", updatedAt: Date.now(),
  })) as never);
}

async function seed(lang: "he" | "en") {
  const t = now();
  const he = lang === "he";
  await db.accounts.put({ id: ACC, institutionId: "il-technion", userId: 1, fullname: he ? "סטודנטית לדוגמה" : "Sample Student", siteUrl: "https://moodle.demo.invalid", tokenRef: "demo", createdAt: Date.now(), status: "ok", lastSyncOk: Date.now() });
  await setKV("settings.displayName", he ? "נועה (הדגמה)" : "Noa (demo)");

  const courses: Course[] = DEMO_COURSES.map((c) => ({
    id: `${ACC}:${c.n}`, accountId: ACC, moodleId: c.n, shortname: `${c.code}.200`, fullname: he ? c.he : c.en,
    courseHash: `demo-${c.code}-2026a`, courseKey: `demo-${c.code}`, courseCode: c.code, role: "staff" in c && c.staff ? "staff" : "student", ...("staff" in c && c.staff ? { roleNames: [he ? "מתרגל/ת" : "Teaching assistant"] } : {}), semester: "2026a", lastSync: Date.now(),
  }));
  await db.courses.bulkPut(courses);
  const cid = (n: number) => `${ACC}:${n}`;

  const demoFile = (n: number, dir: string, filename: string, size: number) => ({ filename, size, fileurl: `https://sandbox.moodledemo.net/pluginfile.php/${n}/${dir}/${filename}?forcedownload=1` });
  await db.sections.bulkPut(DEMO_COURSES.flatMap((c) => [1, 2, 3].map((w) => ({
    id: `${cid(c.n)}:${w}`, courseId: cid(c.n), name: he ? `שבוע ${w}` : `Week ${w}`, summary: "",
    modules: [
      { id: c.n * 100 + w, name: he ? `הרצאה ${w}` : `Lecture ${w}`, modname: "resource", files: [demoFile(c.n, `lec${w}`, `lecture_${w}.pdf`, 1_400_000 + w * 210_000)] },
      { id: c.n * 100 + w + 50, name: he ? `תרגול ${w}` : `Tutorial ${w}`, modname: "resource", files: [demoFile(c.n, `tut${w}`, [`tutorial_${w}.pptx`, `tutorial_${w}.docx`, `tutorial_${w}.py`][w - 1], [2_300_000, 180_000, 6_400][w - 1])] },
      // A sample Panopto activity, so the recordings card can be seen in the demo (opens the public Moodle sandbox).
      ...(w === 1 ? [{ id: c.n * 100 + 98, name: he ? "חומרי עזר ופתרונות תרגילים מסמסטרים קודמים (כולל דפי נוסחאות)" : "Supporting material and exercise solutions from previous semesters (with formula sheets)", modname: "folder",
        files: [he ? "פתרון_תרגיל_בית_1_מבני_נתונים_סמסטר_חורף_תשפ״ו_גרסה_סופית_מתוקנת.pdf" : "homework_1_solution_data_structures_winter_semester_final_corrected_version.pdf", he ? "דף_נוסחאות.pdf" : "formula_sheet.pdf", "lecture-notes-week1-annotated-slides-with-examples.pptx"]
          .map((filename, k) => ({ filename, fileurl: `https://sandbox.moodledemo.net/pluginfile.php/${c.n}/${k}/${encodeURIComponent(filename)}` })) }] : []),
      ...(w === 1 ? [{ id: c.n * 100 + 99, name: he ? "הקלטות ההרצאות (Panopto)" : "Lecture recordings (Panopto)", modname: "lti", url: `https://sandbox.moodledemo.net/mod/lti/view.php?id=${c.n * 100 + 99}` }] : []),
    ],
  }))));
  // Course information written in Moodle, for the syllabus scan to find.
  await db.sections.put({ id: `${cid(2)}:0`, courseId: cid(2), name: he ? "כללי" : "General", summary: "", modules: [{ id: 290, name: he ? "מידע כללי על הקורס" : "Course information", modname: "page", description: (he
    ? ["מרצה: ד״ר אורי דוגמה, lecturer@example.org, שעות קבלה: יום ג׳ 14:00-15:00, חדר 512", "הרכב הציון", "מבחן סופי 75%", "גיליונות בית 25% (מגן)", "יש להגיש 8 מתוך 10 גיליונות", "נושאי הקורס", "שבוע 1: אותות בזמן רציף", "שבוע 2: מערכות לינאריות וקונבולוציה", "שבוע 3: התמרת פורייה"]
    : ["Lecturer: Dr. Alex Example, lecturer@example.org, office hours: Tuesday 14:00-15:00, room 512", "Grading", "Final exam 75%", "Homework 25% (magen)", "Best 8 of 10 homework sheets count", "Topics", "Week 1: Continuous-time signals", "Week 2: Linear systems and convolution", "Week 3: The Fourier transform"]).map((x) => `<p>${x}</p>`).join("") }] });
  // Past exams, as courses often keep them: a folder of exams and solutions with years and exam dates in the names.
  const examFiles = (n: number, names: string[]) => names.map((filename, k) => ({ filename, fileurl: `https://sandbox.moodledemo.net/pluginfile.php/${n}/exams/${k}/${encodeURIComponent(filename)}` }));
  await db.sections.bulkPut([
    { id: `${cid(1)}:90`, courseId: cid(1), name: he ? "מבחני עבר" : "Past exams", summary: "", modules: [
      { id: 190, name: he ? "מבחנים ופתרונות" : "Exams and solutions", modname: "folder", files: examFiles(1, [
        'מבחן_מבני_נתונים_תשפ"ה_מועד_א.pdf', 'פתרון_מבחן_תשפ"ה_מועד_א.pdf', 'מבחן_מבני_נתונים_תשפ"ה_מועד_ב.pdf',
        "DS1_exam_202301_moed_A.pdf", "DS1_exam_202301_moed_A_solution.pdf", "DS1_exam_202301_moed_B.pdf", "DS1_exam_202302_moed_A_with_solutions.pdf",
        'בוחן_אמצע_תשפ"ד.pdf', 'פתרון_בוחן_אמצע_תשפ"ד.pdf']) },
    ] },
    { id: `${cid(3)}:90`, courseId: cid(3), name: he ? "בחינות קודמות" : "Previous exams", summary: "", modules: [
      { id: 390, name: he ? "בחינות 2022–2024" : "Exams 2022–2024", modname: "folder", files: examFiles(3, [
        "calc2_final_2024_moed_a.pdf", "calc2_final_2024_moed_a_sol.pdf", "calc2_final_2023_moed_b.pdf", "calc2_final_2022_moed_a.pdf", "calc2_final_2022_moed_a_solution.pdf"]) },
    ] },
    // What a lecturer already hid in Moodle: one item, and a whole section.
    { id: `${cid(5)}:92`, courseId: cid(5), name: he ? "טיוטות למבחן" : "Exam drafts", summary: "", hidden: true, modules: [
      { id: 593, name: he ? "טיוטת מבחן מועד א׳" : "Exam draft, first sitting", modname: "resource" },
    ] },
    { id: `${cid(5)}:91`, courseId: cid(5), name: he ? "פתרונות וקישורים" : "Solutions and links", summary: "", modules: [
      { id: 591, name: he ? "פתרון תרגיל בית 4" : "Homework 4 solution", modname: "resource", hidden: true },
      { id: 592, name: he ? "סביבת העבודה" : "Work environment", modname: "url", files: [{ filename: "link", fileurl: "http://localhost:8888/lab" }] },
      { id: 593, name: he ? "דוגמאות קוד" : "Code samples", modname: "folder", files: [] },
    ] },
  ]);

  const a = (n: number, id: number, name: string, inDays: number, status?: string): Assignment =>
    ({ id: `${cid(n)}:${id}`, courseId: cid(n), assignId: id, cmid: id + 1000, name, intro: "", duedate: t + Math.round(inDays * DAY), submissionStatus: status });
  const assigns = [
    a(1, 11, he ? "תרגיל בית 2 – עצי AVL" : "Homework 2 – AVL trees", 2.3),
    a(1, 12, he ? "תרגיל רטוב 1" : "Programming assignment 1", 9),
    a(1, 10, he ? "תרגיל בית 1" : "Homework 1", -6, "submitted"),
    a(2, 21, he ? "גיליון 3 – התמרת פורייה" : "Sheet 3 – Fourier transform", 1.2),
    a(3, 31, he ? "תרגיל 5 – אינטגרלים כפולים" : "Exercise 5 – double integrals", 4),
    a(4, 41, he ? "דוח מעבדה 2" : "Lab report 2", 6),
    a(2, 22, he ? "גיליון 4 – דגימה" : "Sheet 4 – sampling", 8, "submitted"), // handed in early: ✓, never red
  ];
  await db.assignments.bulkPut(assigns);
  // Moodle's calendar lists every open assignment; the app trusts it to tell what is still due.
  await db.deadlines.bulkPut(assigns.filter((x) => x.submissionStatus !== "submitted").map((x) => ({
    id: `${ACC}:event:${x.assignId}`, courseId: x.courseId, name: x.name, due: x.duedate, modulename: "assign", instance: x.assignId,
  })));
  // The TA course (5): assignments to grade, never listed as the user's own deadlines.
  await db.assignments.bulkPut([
    a(5, 51, he ? "תרגיל בית 3 – רקורסיה ולולאות" : "Homework 3 – recursion and loops", -2),
    a(5, 52, he ? "תרגיל בית 4 – מיון" : "Homework 4 – sorting", 6),
  ]);
  await setKV(`staff.ws.${cid(5)}`, {
    team: [{ id: "ta-me", name: he ? "אני" : "Me" }, { id: "ta-yoav", name: he ? "יואב בר" : "Yoav Bar" }, { id: "ta-shira", name: he ? "שירה טל" : "Shira Tal" }],
    me: "ta-me",
    rubrics: { [`${cid(5)}:51`]: { questions: [{ id: "q1", label: he ? "שאלה 1 – קוד" : "Q1 – code", max: 60 }, { id: "q2", label: he ? "שאלה 2 – סיבוכיות" : "Q2 – complexity", max: 40 }],
      deductions: [{ id: "d1", label: he ? "גלישה מגבולות המערך" : "Array index out of bounds", points: -10, q: "q1" }, { id: "d2", label: he ? "שכח מקרה קצה n=0" : "Missed edge case n=0", points: -5, q: "q1" }, { id: "d3", label: he ? "סיבוכיות לא נכונה" : "Wrong complexity", points: -15, q: "q2" }] } },
    splits: { [`${cid(5)}:51`]: { mode: "equal", tas: ["ta-me", "ta-yoav", "ta-shira"] } },
    grades: {}, last: {}, sections: [], graded: { day: new Date().toLocaleDateString("en-CA"), n: 23 },
    snippets: { course: { max: 100, from: "max", items: [
      { id: "s1", cat: he ? "נכונות" : "Correctness", text: he ? "חסר מקרה קצה n=0" : "Missing the edge case n=0", pts: -4 },
      { id: "s2", cat: he ? "נכונות" : "Correctness", text: he ? "לולאה חורגת מגבולות המערך" : "The loop runs past the end of the array", pts: -10 },
      { id: "s3", cat: he ? "סיבוכיות" : "Complexity", text: he ? "סיבוכיות לא אופטימלית" : "The running time isn't optimal", pts: -8 },
      { id: "s4", cat: he ? "סיבוכיות" : "Complexity", text: he ? "חסר נימוק לסיבוכיות המקום" : "The space complexity isn't justified", pts: -3 },
      { id: "s5", cat: he ? "חיובי" : "Positive", text: he ? "הוכחה נקייה ומדויקת" : "A clean and precise proof", pts: 0 },
    ] } },
    tasks: [
      { id: "t1", title: he ? "העלאת פתרון תרגול 7" : "Upload tutorial 7 solution", assignee: "ta-me", status: "todo", due: (t + 2 * DAY) * 1000, createdAt: t * 1000 },
      { id: "t2", title: he ? "כתיבת תרגיל בית 5" : "Write homework 5", assignee: "ta-yoav", status: "doing", createdAt: t * 1000 },
      { id: "t3", title: he ? "בדיקת שאלה 2 במועד א׳" : "Grade question 2 of exam A", assignee: "ta-shira", status: "done", createdAt: t * 1000 },
    ],
    feed: [{ id: "f1", by: he ? "יואב בר" : "Yoav Bar", text: he ? "חילקתי את תרגיל 3 שווה בשווה. מי שמסיים, תעדכנו פה 🙏" : "I split HW 3 evenly. Post here when you finish 🙏", at: t * 1000 - 3600_000 }],
    updatedAt: t * 1000,
  });
  // A reserve-duty extension on one assignment: shown with the original date struck through.
  const moved = assigns[3];
  await setKV(OVERRIDES_KEY, { [moved.id]: { customDue: moved.duedate + 7 * DAY, originalDue: moved.duedate, reason: "miluim", updatedAt: Date.now() } });
  await db.deadlines.put({ id: `${ACC}:event:900`, courseId: cid(4), name: he ? "בוחן אמצע" : "Midterm quiz", due: t + 12 * DAY, modulename: "quiz" });

  const g = (n: number, item: number, name: string, raw: number | null, weight: number): Grade =>
    ({ id: `${cid(n)}:${item}`, courseId: cid(n), itemId: item, name, itemtype: "mod", itemmodule: "assign", weight, raw, min: 0, max: 100, graded: raw == null ? undefined : t - item * 2 * DAY - n * 3600, isNew: n === 1 && item === 2 });
  await db.grades.bulkPut([
    g(1, 1, he ? "תרגיל בית 1" : "Homework 1", 92, 0.1), g(1, 2, he ? "תרגיל רטוב 1" : "Programming 1", 88, 0.1),
    g(1, 3, he ? "מבחן" : "Exam", null, 0.8),
    g(3, 1, he ? "תרגיל בית 1" : "Homework 1", 90, 0.075), g(3, 2, he ? "תרגיל בית 2" : "Homework 2", 98, 0.075), g(3, 3, he ? "מבחן אמצע" : "Midterm exam", 72, 0.2),
    g(3, 4, he ? "מבחן מסכם - מועד א׳" : "Final exam - Moed A", 58, 0.65), g(3, 5, he ? "מבחן מסכם - מועד ב׳" : "Final exam - Moed B", 81, 0),
  ]);
  // Physics lab: five reports, four required, the lowest one doesn't count.
  await db.grades.bulkPut([
    ...[88, 0, 94, null, null].map((raw, i) => g(4, i + 1, he ? `דוח מעבדה ${i + 1}` : `Lab report ${i + 1}`, raw, 0.08)),
    { ...g(4, 9, he ? "בחינה מסכמת" : "Final exam", null, 0.6), itemtype: "manual", itemmodule: undefined },
  ]);
  await setKV(`grades.quota.${cid(4)}`, { "mod:assign": { required: 4, total: 5, dropLowest: 1 } });
  await setKV(`grades.quota.${cid(1)}`, { "mod:assign": { required: 2 } });
  {
    const at = Date.now() - 2 * 3600_000, href = (n: number, q: string) => `#/course/${encodeURIComponent(cid(n))}?tab=${q}`;
    const ch = (n: number, id: string, kind: Change["kind"], title: string, q: string, x: Partial<Change> = {}): Change => ({ id: `demo-ch-${id}`, courseId: cid(n), kind, title, href: href(n, q), at, ...x });
    await setKV(CHANGES_KEY, [
      ch(3, "due", "deadline", he ? "תרגיל 5 – אינטגרלים כפולים" : "Exercise 5 – double integrals", "assignments", { from: t + 2 * DAY, to: t + 4 * DAY }),
      ch(1, "sol", "solution", he ? "מבחנים ופתרונות" : "Exams and solutions", "materials&m=190", { where: he ? "מבחני עבר" : "Past exams" }),
      ch(1, "desc", "description", he ? "תרגיל רטוב 1" : "Programming assignment 1", "assignments"),
      ch(1, "grade", "grade", he ? "תרגיל רטוב 1" : "Programming 1", "grades"),
      ch(1, "msg", "announcement", he ? "שינוי חדר לתרגול ביום רביעי" : "Wednesday tutorial moves rooms", "forums"),
      ch(3, "file", "file", he ? "בחינות 2022–2024" : "Exams 2022–2024", "materials&m=390", { where: he ? "בחינות קודמות" : "Previous exams", at: at - DAY * 1000 }),
      ch(2, "old", "announcement", he ? "פורסמו פתרונות לגיליון 2" : "Sheet 2 solutions are up", "forums", { at: at - 2 * DAY * 1000, read: true }),
    ]);
  }
  // Set up from a syllabus, so there is something to share as a starter pack.
  await setKV(`grades.scheme.${cid(1)}`, { weights: [{ name: he ? "תרגילי בית" : "Homework", kind: "homework", pct: 20 }, { name: he ? "מבחן" : "Exam", kind: "exam", pct: 80 }], magen: false, minExam: 55 });
  { const { blank, modelKey, PRESETS, withParts } = await import("../grades/scheme"), year1 = withParts(blank(), PRESETS[1].parts.map(([kind, weight, rule]) => ({ kind, weight, rule })));
    await setKV(modelKey(cid(1)), { ...withParts(blank(), [{ kind: "homework", weight: 20, rule: "mandatory" }]), finalExam: { sittings: {}, sittingPolicy: "last", minExamGrade: 55 } });
    await setKV(modelKey(cid(3)), year1); // the grades themselves come from the Moodle items above
  }
  await setKV(`course.links.${cid(1)}`, [{ title: he ? "ויזואליזציה של מבני נתונים" : "Data structure visualizations", url: "https://visualgo.net/en" }, { title: he ? "הקורס של MIT" : "The MIT course", url: "https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/" }]);
  { const { cleanReview, reviewsKey } = await import("../social/reviewBody"), ck = courses[0].courseKey;
    const tips = he ? ["להתחיל את תרגילי הבית ביום שהם עולים, במיוחד הרטובים.", "המבחנים משחזורים של 3 השנים האחרונות הכי דומים.", "התרגולים מוקלטים וברורים מאוד, שווה לראות לפני ההרצאה.", "לא להזניח את ההוכחות, הן חצי מהמבחן.", "", "דף נוסחאות מסודר חוסך המון זמן במבחן."]
      : ["Start homework the day it is posted, especially the programming ones.", "Reconstructed exams from the last 3 years are the closest.", "The recorded tutorials are very clear; watch them before the lecture.", "Don't neglect the proofs, they are half the exam.", "", "A tidy formula sheet saves a lot of time in the exam."];
    if (ck) await setKV(reviewsKey(ck), Object.fromEntries(tips.map((tip, i) => { const author = fakeKey(200 + i); return [author, { ...cleanReview({ hours: [8, 10, 7, 12, 9, 8][i], fair: [4, 3, 4, 3, 5, 4][i], material: [5, 4, 5, 4, 4, 5][i], rec: i !== 3, tip, sem: ["2026A", "2025B", "2025A"][i % 3] }), id: `demo-review-${i}`, author, at: t - (i + 1) * 9 * DAY }]; })));
  }
  // Reserve duty last week: missed classes to catch up on. Sealed like the real one.
  { const { addDays, EMPTY, saveDossier } = await import("../miluim/dossier"), { vault } = await import("../crypto/vault"), today = new Date().toLocaleDateString("en-CA");
    if (vault.isUnlocked()) await saveDossier({ ...EMPTY, periods: [{ id: "demo-duty", from: addDays(today, -9), to: addDays(today, -3), note: he ? "אימון (הדגמה)" : "Training (demo)" }] });
  }
  { const { defaultDue, saveEntry, saveProgram } = await import("../life/hours");
    await saveProgram({ id: "demo-perach", name: he ? "פר״ח" : "Perach mentoring", target: 120, due: defaultDue(), createdAt: Date.now() });
    const what = he ? ["חונכות: שיעורי בית בחשבון", "חונכות: משחק וקריאה", "מפגש צוות חונכים", "חונכות: הכנה למבחן"] : ["Mentoring: math homework", "Mentoring: games and reading", "Mentors' team meeting", "Mentoring: exam prep"];
    for (let i = 0; i < 20; i++) await saveEntry({ id: `demo-h-${i}`, p: "demo-perach", date: new Date((t - (i * 4 + 1) * DAY) * 1000).toLocaleDateString("en-CA"), min: i % 4 === 2 ? 180 : 240, from: "16:00", to: i % 4 === 2 ? "19:00" : "20:00", what: what[i % 4], who: he ? "רכזת: מיכל" : "Coordinator: Michal" });
  }
  await setKV("grades.meta", {
    [cid(1)]: { credits: 3, include: true, category: "required" },
    [cid(2)]: { credits: 4, include: true },
    [cid(3)]: { credits: 5, include: true, attempts: [{ id: "a1", term: "a", score: 58 }, { id: "b1", term: "b", score: 81 }], attemptRule: "last" },
    [cid(4)]: { credits: 3.5, include: true, outcome: "exempt", category: "science" },
  });
  await setKV("grades.degreeTarget", 155);
  await setKV(`syllabus.${cid(1)}`, { items: { "m:101": { status: "mastered", exam: true }, "m:151": { status: "reviewed", exam: true }, "m:102": { status: "started", exam: true, minutes: 90 }, "m:103": { exam: true, minutes: 120 } }, custom: [{ id: "r24", title: he ? "שחזור 2024 מועד א׳" : "2024 exam reconstruction" }], examDate: (t + 12 * DAY) * 1000 });
  const note = (id: string, n: number, title: string, body: string, p: Record<string, unknown> = {}) => ({ id, courseId: cid(n), title, body, tags: [], versions: [], createdAt: t * 1000, updatedAt: t * 1000 - id.length * 60_000, ...p });
  await db.notes.bulkPut([
    note("demo-note-1", 1, he ? "דייקסטרה" : "Dijkstra", he
      ? "## רעיון\nמוציאים מהתור את הקודקוד עם המרחק הקטן ביותר ומרפים את שכניו.\n\nסיבוכיות: $O((V+E)\\log V)$ עם ערימה בינארית.\n\nלא עובד עם משקלים שליליים: ראו [[בלמן-פורד]]. השוואה ל-[[BFS]]."
      : "## Idea\nPop the vertex with the smallest distance and relax its neighbours.\n\nComplexity: $O((V+E)\\log V)$ with a binary heap.\n\nNo negative weights: see [[Bellman-Ford]]. Compare with [[BFS]].", { unit: he ? "גרפים" : "Graphs", pinToCheatSheet: true, tags: ["exam"] }),
    note("demo-note-2", 1, "BFS", he ? "מרחקים בגרף לא ממושקל: $O(V+E)$.\n\n```python\nq = deque([s]); dist[s] = 0\n```" : "Distances in an unweighted graph: $O(V+E)$.\n\n```python\nq = deque([s]); dist[s] = 0\n```", { unit: he ? "גרפים" : "Graphs", pinToCheatSheet: true }),
    note("demo-note-3", 1, he ? "משפט המאסטר" : "Master theorem", "$T(n)=aT(n/b)+f(n)$\n\n$$T(n)=\\Theta(n^{\\log_b a})\\text{ if } f(n)=O(n^{\\log_b a-\\epsilon})$$", { unit: he ? "רקורסיה" : "Recursion", pinToCheatSheet: true }),
  ]);
  { 
    for (const d of demoDocs(he)) {
      const id = `${cid(1)}:moodle:${d.title}`, meta = { docId: id, courseId: cid(1), docTitle: d.title };
      await db.studyDocs.put({ id, courseId: cid(1), title: d.title, kind: "pdf", pages: d.pages.length, emptyPages: 0, chars: d.pages.reduce((n, [, x]) => n + x.length, 0), visualHebrew: false, fixedHebrew: false, source: "moodle", addedAt: Date.now() });
      await db.studyChunks.bulkPut(d.pages.map(([page, text], index) => ({ ...meta, id: `${id}:${page}:${index}`, page, index, text })));
    }
  }
  await setKV("grades.manual", [
    { id: "d1", name: he ? "מבוא למדעי המחשב" : "Intro to CS", credits: 4, grade: 86, semester: "2024a", category: "required" },
    { id: "d2", name: he ? "חדו״א 1מ׳" : "Calculus 1", credits: 5, grade: 71, semester: "2024a", category: "science" },
    { id: "d3", name: he ? "אלגברה 1מ׳" : "Algebra 1", credits: 5, grade: 77, semester: "2024b", category: "science" },
    { id: "d4", name: he ? "מערכות ספרתיות" : "Digital systems", credits: 3, grade: 90, semester: "2024b", category: "required" },
    { id: "d5", name: he ? "כדורסל" : "Basketball", credits: 1, grade: 100, semester: "2025a", category: "enrichment" },
    { id: "d6", name: he ? "מבני נתונים ממ״ח" : "Discrete math", credits: 4, grade: 82, semester: "2025a", category: "required" },
  ]);

  const post = (n: number, i: number, p: Partial<Post>): Post => ({
    id: `demo-post-${n}-${i}`, courseHash: courses[n - 1].courseHash, courseKey: courses[n - 1].courseKey, kind: "question",
    author: fakeKey(n * 10 + i), body: "", tags: [], createdAt: t - (i + 1) * 3600 * 5, upvotes: 0, voters: [], ...p,
  });
  await db.posts.bulkPut([
    post(1, 1, { kind: "summary", authorName: he ? "יונתן" : "Jonathan", upvotes: 7, title: he ? "סיכום: סיבוכיות של דייקסטרה" : "Summary: Dijkstra's complexity",
      body: he ? "עם ערימה בינארית הזמן הוא $O((V+E)\\log V)$, ועם ערימת פיבונאצ'י $O(E + V\\log V)$.\n\n```python\nimport heapq\ndef dijkstra(g, s):\n    dist = {s: 0}\n    pq = [(0, s)]\n    while pq:\n        d, u = heapq.heappop(pq)\n        for v, w in g[u]:\n            if d + w < dist.get(v, float('inf')):\n                dist[v] = d + w\n                heapq.heappush(pq, (dist[v], v))\n    return dist\n```"
        : "With a binary heap the running time is $O((V+E)\\log V)$; with a Fibonacci heap $O(E + V\\log V)$.\n\n```python\nimport heapq\ndef dijkstra(g, s):\n    dist = {s: 0}\n    pq = [(0, s)]\n    while pq:\n        d, u = heapq.heappop(pq)\n        for v, w in g[u]:\n            if d + w < dist.get(v, float('inf')):\n                dist[v] = d + w\n                heapq.heappush(pq, (dist[v], v))\n    return dist\n```" }),
    post(1, 2, { authorName: he ? "מאיה" : "Maya", upvotes: 3, title: he ? "בשאלה 3 בתרגיל 2, מותר להניח שהעץ מאוזן?" : "Homework 2, question 3: may we assume the tree is balanced?",
      body: he ? "או שצריך להוכיח שהגובה הוא $O(\\log n)$?" : "Or do we need to prove the height is $O(\\log n)$?" }),
    post(2, 1, { kind: "summary", authorName: he ? "עומר" : "Omer", upvotes: 5, title: he ? "טבלת התמרות פורייה שימושיות" : "Handy Fourier transform pairs",
      body: "$$x(t)=e^{-at}u(t) \\;\\Longleftrightarrow\\; X(j\\omega)=\\frac{1}{a+j\\omega}$$" }),
    post(1, 3, { kind: "past_exam", authorName: he ? "דנה" : "Dana", upvotes: 9, title: he ? "מבחן 2025 חורף מועד א׳ – שחזור" : "Exam 2025 winter, moed A – reconstruction",
      body: he ? "שחזור של 4 השאלות. שאלה 2 הייתה על ערמות בינומיות." : "Reconstruction of all 4 questions. Question 2 was on binomial heaps.",
      exam: { year: 2025, semester: "a", moed: "a", examKind: "reconstruction", hasOfficialSolution: false, questions: 4 } }),
  ]);

  // The course taught in the demo: questions the staff answered, for the clarifications announcement.
  const ta = fakeKey(91), taName = he ? "יואב בר" : "Yoav Bar";
  await setKV(`roster.${courses[4].courseHash}`, [taName.toLowerCase()]);
  await setKV(`roster.keys.${courses[4].courseHash}`, { [ta]: taName });
  await db.posts.bulkPut([
    post(5, 1, { authorName: he ? "נועם" : "Noam", tags: [he ? "תרגיל 4" : "HW 4"], title: he ? "מותר להשתמש ב-sorted בשאלה 2?" : "May we use sorted in question 2?", body: he ? "או שצריך לממש את המיון לבד?" : "Or do we implement the sort ourselves?" }),
    post(5, 2, { kind: "answer", parentId: "demo-post-5-1", author: ta, authorName: taName, staffClaim: taName, body: he ? "צריך לממש לבד. מותר להשתמש ב-`sorted` רק כדי לבדוק את התוצאה." : "Implement it yourselves. You may use `sorted` only to check the result.", createdAt: t - 3600 * 4 }),
    post(5, 3, { authorName: he ? "ליאור" : "Lior", tags: [he ? "תרגיל 4" : "HW 4"], title: he ? "האם להחזיר רשימה חדשה או לשנות במקום?" : "Return a new list or change it in place?", body: "" }),
    post(5, 4, { kind: "answer", parentId: "demo-post-5-3", author: fakeKey(92), authorName: he ? "עדי" : "Adi", body: he ? "אני שיניתי במקום." : "I changed it in place.", createdAt: t - 3600 * 3 }),
  ]);

  // A study group with a conversation, shared tasks and a whiteboard someone already drew on.
  const gid = DEMO_GROUP;
  await db.groups.put({ id: gid, name: he ? "חברותא למבחן במבני נתונים" : "Data Structures exam group", courseHash: courses[0].courseHash, key: btoa("havruta-demo-key-havruta-demo-key".slice(0, 32)), createdAt: Date.now() - 6 * DAY * 1000 });
  const talk = (n: number, author: string, x: Partial<Post>) => post(1, n, { id: `demo-gpost-${n}`, groupId: gid, kind: "discussion", authorName: author, upvotes: 0, ...x });
  await db.posts.bulkPut([
    talk(41, he ? "מאיה" : "Maya", { title: he ? "נפגשים ביום חמישי ב-18:00 בספרייה?" : "Meet on Thursday at 18:00 in the library?", body: he ? "אפשר גם בחדר החי למי שבבית." : "Or in the live room for whoever is at home.", createdAt: t - 3600 * 5 }),
    talk(42, he ? "עומר" : "Omer", { kind: "answer", parentId: "demo-gpost-41", body: he ? "מתאים לי. אני מביא את הפתרונות של 2025." : "Works for me. I'll bring the 2025 solutions.", createdAt: t - 3600 * 4 }),
    talk(43, he ? "דנה" : "Dana", { kind: "summary", title: he ? "סיכום סיבוכיות של עצי חיפוש" : "Search tree complexity, summed up", body: "| | AVL | B-Tree |\n|---|---|---|\n| find | $O(\\log n)$ | $O(\\log n)$ |\n| insert | $O(\\log n)$ | $O(\\log n)$ |", upvotes: 4, createdAt: t - 3600 * 28 }),
  ]);
  { const { newCard: card, setField } = await import("../social/kanban"); const now = Date.now(), by = "demo";
    const c = (n: number, title: string, col: "todo" | "writing" | "review" | "done", who = "", days = 0) => { let k = card(`demo-task-g${n}`, title, by, now - 1000, col, n); if (who) k = setField(k, "assignee", who, by, now); if (days) k = setField(k, "due", t + days * DAY, by, now); return k; };
    const cards = [
      c(1, he ? "לפתור את מבחן 2025 מועד ב׳" : "Solve the 2025 moed B exam", "todo", he ? "עומר" : "Omer", 4), c(2, he ? "10 שאלות על ערמות" : "10 questions on heaps", "todo"),
      c(3, he ? "דף נוסחאות משותף" : "Shared formula sheet", "writing", he ? "דנה" : "Dana", 6), c(4, he ? "הוכחת הגובה של עץ AVL" : "Proof of the AVL tree height", "review", he ? "מאיה" : "Maya", 2),
      c(5, he ? "סיכום הרצאות 1–4" : "Summary of lectures 1–4", "done", he ? "דנה" : "Dana")];
    await setKV(`kanban.${gid}`, Object.fromEntries(cards.map((x) => [x.id, x])));
    const maya = { id: "demo-maya", name: he ? "מאיה" : "Maya", color: "#7c3aed" }, at = now - 3600_000; let z = 0;
    const el = (kind: string, x: number, y: number, w: number, h: number, more: object = {}) => ({ id: `demo-el-${++z}`, kind, x, y, w, h, c: 2, sw: 3, z, by: maya, at, up: at, ...more });
    const node = (x: number, y: number, v: string, col = 2) => [el("ellipse", x, y, 56, 56, { c: col }), el("text", x + 12, y + 14, 40, 30, { text: v, fs: 20, c: 0 })];
    await setKV(boardKey(gid), { clearedAt: 0, dead: [], els: [
      el("text", 40, -20, 420, 40, { text: he ? "סיבוב ימינה בעץ AVL" : "Right rotation in an AVL tree", fs: 26, c: 0 }),
      el("line", 178, 114, -52, 62), el("line", 98, 214, -44, 56), ...node(170, 60, "30", 1), ...node(90, 160, "20"), ...node(20, 256, "10"),
      el("arrow", 270, 180, 110, 0, { c: 3 }), el("line", 530, 134, -56, 70), el("line", 560, 134, 58, 70), ...node(518, 80, "20"), ...node(438, 196, "10"), ...node(598, 196, "30"),
      el("sticky", 700, 60, 190, 130, { text: he ? "אחרי הסיבוב כל גורמי האיזון חוזרים ל-0" : "After the rotation every balance factor is 0 again", fs: 18, c: 0 }),
    ] });
  }

  await db.flashcards.bulkPut([
    newCard({ courseId: cid(1), front: he ? "מה הגובה המקסימלי של עץ AVL עם n צמתים?" : "Max height of an AVL tree with n nodes?", back: "$\\approx 1.44\\log_2 n$", difficulty: "medium" }),
    newCard({ courseId: cid(1), front: he ? "סיבוכיות בניית ערמה מ-n איברים" : "Building a heap from n items", back: "$O(n)$", difficulty: "easy" }),
    newCard({ courseId: cid(2), front: he ? "מהי התמרת פורייה של $\\delta(t)$?" : "Fourier transform of $\\delta(t)$?", back: "$1$", difficulty: "easy" }),
  ]);

  await db.plannerItems.put({ id: "demo-ext-1", title: he ? "פרויקט במערכות – הגשה ב-Git" : "Systems project – hand in on Git", courseId: cid(2), url: "https://git.demo.invalid/project",
    due: t + 5 * DAY, hours: 6, checklist: [{ id: "s1", text: he ? "לקרוא את ההנחיות" : "Read the brief", done: true }, { id: "s2", text: he ? "לכתוב קוד" : "Write the code", done: false }], status: "doing", updatedAt: Date.now() });
  await db.studySessions.bulkPut([1, 2, 3, 5, 6, 9, 12].map((n, i) => ({ id: `demo-ss-${n}`, start: (t - n * DAY) * 1000, minutes: [50, 25, 90, 50, 25, 50, 75][i], courseId: cid((i % 3) + 1), updatedAt: Date.now() })));

  // Three finished exercises of course 1, each with the time it took: the planner learns from them.
  await db.plannerItems.bulkPut([20, 14, 8].map((n, i) => ({ id: `demo-past-${i}`, title: he ? `תרגיל ${i + 1}` : `Exercise ${i + 1}`, courseId: cid(1), due: t - n * DAY, checklist: [], status: "done" as const, updatedAt: Date.now() })));
  await db.studySessions.bulkPut([22, 21, 16, 15, 10].map((n, i) => ({ id: `demo-hw-${n}`, start: (t - n * DAY) * 1000, minutes: [120, 100, 110, 100, 200][i], courseId: cid(1), updatedAt: Date.now() })));

  const isoDay = (off: number) => { const x = new Date(); x.setDate(x.getDate() + off); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const day = (d: number, start: string, end: string, n: number, kind: "lecture" | "tutorial") =>
    ({ id: `demo-class-${n}-${d}-${start}`, courseId: cid(n), title: courses[n - 1].fullname, day: d, start, end, kind, source: "manual" as const, from: isoDay(-50), until: isoDay(48), updatedAt: Date.now() });
  await db.classes.bulkPut([day(0, "10:30", "12:30", 1, "lecture"), day(2, "14:30", "16:30", 2, "lecture"), day(3, "08:30", "10:30", 3, "lecture"), day(3, "12:30", "13:30", 1, "tutorial"), day(4, "10:30", "12:30", 4, "lecture")]);

  // Today's schedule: a tutorial on today's weekday, a meeting and a task (one already done).
  const today = new Date(); const at = (dayOff: number, h: number, m = 0) => { const d = new Date(today); d.setDate(d.getDate() + dayOff); d.setHours(h, m, 0, 0); return Math.floor(d.getTime() / 1000); };
  { await setKV("schedule.plan", { source: "technion", sem: "2026_201", codes: DEMO_BASKET, manual: [], locked: {}, done: ["01040031", "01040166", "02340129"] }); }
  await db.classes.put(day(today.getDay(), "16:30", "18:30", 2, "tutorial"));
  const next = (today.getDay() + 1) % 7; // the lecture the demo's "cancelled tomorrow" message is about
  if (next !== 3) await db.classes.put(day(next, next === 0 || next === 4 ? "08:30" : "10:30", next === 0 || next === 4 ? "10:30" : "12:30", 3, "lecture"));
  await db.plannerItems.bulkPut([
    { id: "demo-meet-1", kind: "meeting", title: he ? "שעת קבלה עם המתרגל" : "Office hours with the TA", courseId: cid(1), due: at(0, 13), endAt: at(0, 14), checklist: [], status: "todo", updatedAt: Date.now() },
    { id: "demo-task-1", kind: "task", title: he ? "לסכם הרצאה 3" : "Summarise lecture 3", courseId: cid(3), due: at(0, 20), checklist: [], status: "done", updatedAt: Date.now() },
    { id: "demo-task-2", kind: "task", title: he ? "להדפיס דף נוסחאות" : "Print the formula sheet", due: at(1, 9), allDay: true, checklist: [], status: "todo", tags: [he ? "מבחן" : "exam"], updatedAt: Date.now() },
    { id: "demo-task-3", kind: "task", title: he ? "לבקש מהמתרגל בדיקה של טיוטת הדוח" : "Ask the TA to check the report draft", courseId: cid(2), due: at(2, 12), allDay: true, checklist: [], status: "review", tags: [he ? "מעבדה" : "lab"], updatedAt: Date.now() },
    { id: "demo-task-4", kind: "task", title: he ? "לפתור 5 שאלות ממבחני עבר" : "Solve 5 past-exam questions", courseId: cid(3), due: at(3, 12), allDay: true, checklist: [], status: "todo", tags: [he ? "מבחן" : "exam"], updatedAt: Date.now() },
    { id: "demo-exam-1", kind: "exam", title: he ? "בוחן בית בחדו״א" : "Calculus take-home quiz", courseId: cid(3), due: at(1, 18), checklist: [], status: "todo", updatedAt: Date.now() },
    // Moed A and B of Data Structures, for the course's exam hub.
    { id: "demo-exam-ds-a", kind: "exam", title: he ? "מבני נתונים 1 · מועד א׳" : "Data Structures 1 · Moed A (first sitting)", courseId: cid(1), due: at(12, 9), endAt: at(12, 12), checklist: [], status: "todo", updatedAt: Date.now() },
    { id: "demo-exam-ds-b", kind: "exam", title: he ? "מבני נתונים 1 · מועד ב׳" : "Data Structures 1 · Moed B (second sitting)", courseId: cid(1), due: at(40, 9), endAt: at(40, 12), checklist: [], status: "todo", updatedAt: Date.now() },
  ]);

  // Staff announcements and a forum thread, and staff contacts (the emails are made up).
  const disc = (n: number, id: number, kind: "announcement" | "forum", subject: string, message: string, author: string, hoursAgo: number, read = false) =>
    ({ id: `${cid(n)}:${id}`, courseId: cid(n), forumId: kind === "announcement" ? 1 : 2, forumName: kind === "announcement" ? (he ? "הודעות" : "Announcements") : (he ? "פורום שאלות" : "Q&A forum"),
      kind, discussionId: id, subject, message, author, created: t - hoursAgo * 3600, modified: t - hoursAgo * 3600, replies: kind === "forum" ? 3 : 0, read });
  await db.discussions.bulkPut([
    disc(1, 501, "announcement", he ? "שינוי חדר לתרגול ביום רביעי" : "Wednesday tutorial moves rooms", he ? "<p>התרגול ביום רביעי יתקיים בחדר <b>טאוב 4</b> במקום אולם 2. ההקלטה תעלה כרגיל.</p>" : "<p>Wednesday's tutorial will be in <b>Taub 4</b> instead of Hall 2. The recording goes up as usual.</p>", he ? "ד״ר מאיה כהן" : "Dr. Maya Cohen", 3),
    disc(2, 502, "announcement", he ? "פורסמו פתרונות לגיליון 2" : "Sheet 2 solutions are up", he ? "<p>הפתרונות זמינים בתיקיית החומרים. שאלות בפורום, בבקשה.</p>" : "<p>Solutions are in the materials folder. Questions in the forum, please.</p>", he ? "פרופ׳ אורי לוי" : "Prof. Uri Levi", 20),
    disc(1, 503, "forum", he ? "שאלה על סיבוב כפול ב-AVL" : "Question about double rotation in AVL", he ? "<p>בתרגיל 2 סעיף ג׳, האם צריך לבצע סיבוב LR גם כשהגורם הוא 0?</p>" : "<p>In homework 2 part c, do we need an LR rotation when the balance factor is 0?</p>", he ? "סטודנט/ית" : "A student", 30, true),
    disc(3, 504, "announcement", he ? "מועד הבוחן נקבע" : "The quiz date is set", he ? "<p>הבוחן יתקיים בעוד שבועיים. החומר: פרקים 1–4.</p>" : "<p>The quiz is in two weeks. Material: chapters 1–4.</p>", he ? "ד״ר רונית שגיא" : "Dr. Ronit Sagi", 52, true),
    disc(1, 505, "announcement", he ? "הארכה לתרגיל בית 2" : "More time for homework 2", he ? "<p>לבקשת הסטודנטים, ניתנה הארכה של 48 שעות להגשת תרגיל בית 2.</p>" : "<p>As you asked, we are giving a 48 hour extension on Homework 2.</p>", he ? "ד״ר מאיה כהן" : "Dr. Maya Cohen", 26, true),
    disc(3, 506, "announcement", he ? "ההרצאה מחר" : "Tomorrow's lecture", he ? "<p>ההרצאה מחר מבוטלת. ניתן להגיע להרצאה של הקבוצה השנייה בשעה 14:30 עד 16:30.</p>" : "<p>Tomorrow's lecture is cancelled. You can attend the other group's lecture from 14:30 to 16:30.</p>", he ? "ד״ר רונית שגיא" : "Dr. Ronit Sagi", 2, true),
    // Moodle has this one already, under another name.
    disc(3, 507, "announcement", he ? "תזכורת הגשה" : "Submission reminder", he ? `<p>HW5 להגשה עד ${new Date((t + 4 * DAY) * 1000).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" })}.</p>` : `<p>HW5 is due on ${new Date((t + 4 * DAY) * 1000).toLocaleDateString("en-US", { day: "numeric", month: "long" })}.</p>`, he ? "ד״ר רונית שגיא" : "Dr. Ronit Sagi", 30, true),
  ]);
  // Recording chapters, an exam that already took place, and one assignment done in a pair.
  await setKV(`rec.s.${cid(1)}|m199`, { s: "mid", at: 24 * 60 + 15, marks: [
    { id: "rm1", t: 24 * 60 + 15, title: he ? "הגדרת עץ AVL" : "What an AVL tree is" }, { id: "rm2", t: 51 * 60, title: he ? "דוגמה לסיבוב כפול" : "Double rotation example", note: he ? "לחזור על זה לפני המבחן" : "Go over this before the exam" }] });
  await db.plannerItems.put({ id: "demo-exam-past", kind: "exam", title: he ? "בוחן אמצע" : "Midterm quiz", courseId: cid(1), due: at(-9, 9), checklist: [], status: "done", updatedAt: Date.now() });
  await setKV(`staff.contacts.${cid(2)}`, [{ name: he ? "אורי דוגמה" : "Alex Example", role: he ? "מרצה" : "Lecturer" }]); // no address: the syllabus fills it in
  await setKV(`staff.contacts.${cid(1)}`, [
    { name: he ? "ד״ר מאיה כהן" : "Dr. Maya Cohen", role: he ? "מרצה" : "Lecturer", email: "maya.cohen@demo.invalid" },
    { name: he ? "יואב בר" : "Yoav Bar", role: he ? "מתרגל" : "TA", email: "yoav.bar@demo.invalid" },
    { name: he ? "שירה טל" : "Shira Tal", role: he ? "בודקת תרגילים" : "Grader", email: "" },
  ]);
}
