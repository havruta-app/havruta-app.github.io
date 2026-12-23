/**
 * The Moodle client for sites that give no app token: the same answers as MoodleClient, read from the student's own
 * pages through the extension. First Moodle's page functions (lib/ajax/service.php, JSON), then the pages themselves,
 * which are parsed with DOMParser (nothing in them runs or loads) for the themes in use on Moodle 3.x and 4.x.
 *
 * Read only. Anything that would write, and the staff functions, answer "session_unsupported".
 * An assignment's id here is its page number (cmid): the page does not show Moodle's inner number.
 */
import { MoodleClient, MoodleError, isAuthError, type RawDiscussion } from "./client";
import { courseClosed, sessionAjax, sessionFile, sessionHtml, unsupported } from "./extensionBridge";
import { decodeEntities } from "../util/text";
import { pool } from "./submission";
import { MAX_FILE, SubmissionError } from "../staff/submissionLoader";
import { ExtensionFileError } from "./extension";

type Contents = Awaited<ReturnType<MoodleClient["contents"]>>;
type Module = Contents[number]["modules"][number];
type GradeItem = Awaited<ReturnType<MoodleClient["gradeItems"]>>["usergrades"][number]["gradeitems"][number];
type Events = Awaited<ReturnType<MoodleClient["actionEvents"]>>["events"];
type Posts = Awaited<ReturnType<MoodleClient["discussionPosts"]>>["posts"];

/* ---------- reading a page ---------- */

/** Nothing in a parsed page runs. Click handlers are taken out as text first, or the browser logs each one it refuses. */
export const parsePage = (html: string) => new DOMParser().parseFromString(
  html.replace(/<[a-z][^<>]*>/gi, (tag) => tag.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/gi, "")), "text/html");
/** An address found in a page, made absolute. Only http(s). */
export function linkOf(el: Element | null | undefined, base: string, attr = "href"): string | undefined {
  const raw = el?.getAttribute(attr)?.trim();
  if (!raw) return undefined;
  try { const u = new URL(raw, base); return /^https?:$/.test(u.protocol) ? u.href : undefined; } catch { return undefined; }
}
const HIDDEN = ".accesshide, .sr-only, .visually-hidden, script, style, noscript";
const tidy = (s: string) => s.replace(/[\u200b\u200e\u200f\ufeff]/g, "").replace(/\s+/g, " ").trim();
/** What a person sees: without the words meant for screen readers ("File", "Course name"). */
export function textOf(el: Element | null | undefined): string {
  if (!el) return "";
  const c = el.cloneNode(true) as Element;
  c.querySelectorAll(HIDDEN).forEach((x) => x.remove());
  return tidy(c.textContent ?? "");
}
/** A piece of a page as harmless HTML: text, plain formatting, and links and pictures with full http(s) addresses. */
const KEEP = new Set(["A", "B", "BLOCKQUOTE", "BR", "CODE", "DIV", "EM", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "I", "IMG", "LI", "OL", "P", "PRE", "S", "SPAN", "STRONG", "SUB", "SUP", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "U", "UL"]);
const DROP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "FORM", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "LINK", "META", "BASE", "TITLE"]);
export function cleanHtml(el: Element | null | undefined, base: string): string {
  if (!el) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const walk = (n: Node): string => {
    if (n.nodeType === 3) return esc(n.textContent ?? "");
    if (n.nodeType !== 1) return "";
    const e = n as Element, tag = e.tagName.toUpperCase();
    if (DROP.has(tag)) return "";
    const inner = [...e.childNodes].map(walk).join("");
    if (!KEEP.has(tag)) return inner;
    const t = tag.toLowerCase();
    if (tag === "BR" || tag === "HR") return `<${t}>`;
    if (tag === "IMG") { const src = linkOf(e, base, "src"); return src ? `<img src="${esc(src)}" alt="${esc(e.getAttribute("alt") ?? "")}">` : ""; }
    const href = tag === "A" ? linkOf(e, base) : undefined;
    return `<${t}${href ? ` href="${esc(href)}"` : ""}>${inner}</${t}>`;
  };
  return [...el.childNodes].map(walk).join("").trim();
}
const idIn = (url: string | undefined, key = "id") => { try { return Number(new URL(url!).searchParams.get(key)) || 0; } catch { return 0; } };
/** For opening on screen: Moodle adds forcedownload=1 to file links, which would save the file instead. */
export function viewable(url: string): string {
  try { const u = new URL(url); u.searchParams.delete("forcedownload"); return u.href; } catch { return url; }
}

/* ---------- dates written in words ---------- */

const MONTHS = [
  ["jan", "ינואר"], ["feb", "פברואר"], ["mar", "מרץ", "מרס"], ["apr", "אפריל"], ["may", "מאי"], ["jun", "יוני"],
  ["jul", "יולי"], ["aug", "אוגוסט"], ["sep", "ספטמבר"], ["oct", "אוקטובר"], ["nov", "נובמבר"], ["dec", "דצמבר"],
];
/** "Thursday, 23 November 2025, 11:59 PM", "יום חמישי, 23 נובמבר 2025, 23:59", "23/11/25, 23:59" → seconds. 0 when it isn't a date. */
export function readDate(text: string): number {
  const s = tidy(text).toLowerCase();
  let d = 0, m = -1, y = 0;
  const num = /\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/.exec(s);
  if (num) { d = +num[1]; m = +num[2] - 1; y = +num[3]; }
  else {
    m = MONTHS.findIndex((names) => names.some((n) => s.includes(n)));
    const day = /(?:^|[^\d:])(\d{1,2})(?=[^\d:]|$)/.exec(s.replace(/\d{1,2}:\d{2}/g, " ")), year = /\b(20\d\d)\b/.exec(s);
    if (m < 0 || !day) return 0;
    d = +day[1]; y = year ? +year[1] : new Date().getFullYear();
  }
  if (y < 100) y += 2000;
  const t = /(\d{1,2}):(\d{2})\s*(am|pm|לפנה|אחה)?/.exec(s);
  let h = t ? +t[1] : 0;
  if (t?.[3]) { const pm = t[3] === "pm" || t[3] === "אחה"; h = (h % 12) + (pm ? 12 : 0); }
  const at = new Date(y, m, d, h, t ? +t[2] : 0);
  return m < 0 || m > 11 || at.getDate() !== d ? 0 : Math.floor(at.getTime() / 1000);
}

/* ---------- courses ---------- */

export function parseCourses(doc: Document, base: string) {
  const out = new Map<number, { id: number; shortname: string; fullname: string }>();
  for (const a of doc.querySelectorAll('a[href*="/course/view.php"]')) {
    const url = linkOf(a, base), id = idIn(url);
    if (!url || id <= 1 || a.closest(".breadcrumb, footer, #page-footer")) continue; // 1 is the site's front page
    const card = a.closest("[data-course-id], .course-listitem, .coursebox, .card, li") ?? a;
    const name = textOf(a) || textOf(card.querySelector(".coursename, .multiline, .course-title, h3, h4"));
    const prev = out.get(id);
    // The same course is linked from its picture, its name and the menu: the longest text is its full name.
    if (name && (!prev || name.length > prev.fullname.length)) out.set(id, { id, fullname: name, shortname: a.getAttribute("title")?.trim() || prev?.shortname || name });
    else if (prev && name && name.length < prev.fullname.length && prev.shortname === prev.fullname) prev.shortname = name;
  }
  return [...out.values()];
}

/* ---------- the course page ---------- */

/**
 * A course the university hasn't opened to students (or closed): Moodle shows a notice in place of the course.
 * Teaching staff get the course itself, so for them this is never true.
 */
export function isClosedCourse(doc: Document): boolean {
  if (doc.querySelector(SECTIONS) || doc.querySelector(ACTIVITIES)) return false;
  const box = doc.querySelector("#notice") ?? doc.querySelector("#region-main, [role=main]");
  return /currently unavailable to students|(קורס|אתר)[^.]{0,20}(אינו|לא)\s+זמין[^.]{0,20}(סטודנט|תלמיד)|غير متاح[^.]{0,30}(طلاب|طلبة)/i.test(textOf(box));
}

/** Moodle draws a file's kind in its icon (…/f/pdf-24): the only hint of its type before it is opened. */
const EXT: Record<string, string> = {
  pdf: "pdf", document: "docx", writer: "odt", powerpoint: "pptx", impress: "odp", spreadsheet: "xlsx", calc: "ods", archive: "zip", text: "txt",
  jpeg: "jpg", png: "png", gif: "gif", bmp: "bmp", mp3: "mp3", mpeg: "mp4", avi: "avi", quicktime: "mov", html: "html", epub: "epub", markup: "html",
};
const extOf = (icon?: string | null) => EXT[/\/f\/([a-z0-9]+)(?:-\d+)?(?:[?#]|$)/.exec(icon ?? "")?.[1] ?? ""];
const SECTIONS = 'li.section, li[data-for="section"], section[id^="section-"], div.section[id^="section-"], .course-section[data-for="section"]';
const ACTIVITIES = 'li.activity, li[data-for="cmitem"], .activity[id^="module-"], .activity-wrapper[data-for="cmitem"]';

export function parseFolder(doc: Document | Element, base: string): NonNullable<Module["contents"]> {
  const out: NonNullable<Module["contents"]> = [], seen = new Set<string>();
  for (const a of doc.querySelectorAll('a[href*="/pluginfile.php/"]')) {
    const url = linkOf(a, base);
    if (!url || !/\/mod_folder\/content\//.test(url) || seen.has(viewable(url))) continue;
    seen.add(viewable(url));
    const path = new URL(url).pathname.split("/mod_folder/content/")[1].split("/").slice(1).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    out.push({ filename: path[path.length - 1] || textOf(a), fileurl: viewable(url), filepath: `/${path.slice(0, -1).map((x) => `${x}/`).join("")}` });
  }
  return out;
}

function parseModule(el: Element, base: string, siteUrl: string): Module | null {
  const id = Number(/module-(\d+)/.exec(el.id)?.[1] ?? el.getAttribute("data-id") ?? el.querySelector("[data-cmid]")?.getAttribute("data-cmid") ?? 0);
  if (!id) return null;
  const main = [...el.querySelectorAll('a[href*="/mod/"]')].find((a) => /\/mod\/\w+\/view\.php$/.test((() => { try { return new URL(a.getAttribute("href")!, base).pathname; } catch { return ""; } })()) && idIn(linkOf(a, base)) === id);
  const url = linkOf(main, base);
  const modname = /\bmodtype_(\w+)/.exec(el.className)?.[1] ?? /\/mod\/(\w+)\//.exec(url ?? "")?.[1] ?? "label";
  const after = el.querySelector(".contentafterlink, .activity-altcontent, .contentwithoutlink");
  const name = textOf(el.querySelector(".instancename")) || textOf(main) || tidy(el.querySelector("[data-activityname]")?.getAttribute("data-activityname") ?? "");
  const m: Module = { id, modname, name: decodeEntities(name), ...(url ? { url } : {}) };
  const description = cleanHtml(after, base);
  if (description) m.description = description;
  if (modname === "label") m.name ||= textOf(after).slice(0, 80);
  if (el.classList.contains("hiddenactivity") || el.querySelector(".dimmed, .dimmed_text > .activityinstance")) m.visible = 0;
  const limit = textOf(el.querySelector(".availabilityinfo:not(.ishidden)"));
  if (limit) m.availabilityinfo = limit.slice(0, 400);
  if (modname === "resource") {
    const ext = extOf(el.querySelector('img.activityicon, img.icon, img[src*="/f/"]')?.getAttribute("src"));
    const file = m.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || String(id);
    m.contents = [{ filename: !ext || /\.\w{2,5}$/.test(file) ? file : `${file}.${ext}`, fileurl: `${siteUrl}/mod/resource/view.php?id=${id}&redirect=1` }];
  }
  if (modname === "folder") m.contents = parseFolder(el, base);
  return m;
}

export function parseCoursePage(doc: Document, base: string, siteUrl: string): Contents {
  const boxes = [...doc.querySelectorAll(SECTIONS)], out: Contents = [];
  for (const box of boxes) {
    const id = Number(box.getAttribute("data-id") ?? box.getAttribute("data-sectionid") ?? /section-(\d+)/.exec(box.id)?.[1] ?? out.length);
    if (out.some((s) => s.id === id)) continue;
    const own = (e: Element | null) => !!e && e.closest(SECTIONS) === box;
    const title = [...box.querySelectorAll('.sectionname, [data-for="section_title"], .section-title, h2, h3')].find(own);
    const summary = [...box.querySelectorAll(".summary, .summarytext, .section_summary")].find(own);
    const mods = [...box.querySelectorAll(ACTIVITIES)].filter((e) => own(e.parentElement) && !e.parentElement!.closest(ACTIVITIES));
    const modules = mods.map((e) => parseModule(e, base, siteUrl)).filter((m): m is Module => !!m);
    out.push({ id, name: textOf(title) || tidy(box.getAttribute("aria-label") ?? "") || String(out.length), summary: cleanHtml(summary, base), modules, ...(box.classList.contains("hidden") ? { visible: 0 } : {}) });
  }
  return out;
}
/** Moodle 4's own list of the course (core_courseformat_get_state), for course formats that show only part of it on the page. */
export function fromState(json: string, siteUrl: string): Contents {
  type S = { section?: { id: number | string; title?: string; rawtitle?: string; cmlist?: (number | string)[]; visible?: boolean }[]; cm?: { id: number | string; name?: string; module?: string; modname?: string; url?: string; visible?: boolean; uservisible?: boolean }[] };
  let s: S;
  try { s = JSON.parse(json) as S; } catch { return []; }
  const cms = new Map((s.cm ?? []).map((c) => [String(c.id), c]));
  return (s.section ?? []).map((x) => ({
    id: Number(x.id), name: tidy(decodeEntities(x.title ?? x.rawtitle ?? "")), summary: "", ...(x.visible === false ? { visible: 0 } : {}),
    modules: (x.cmlist ?? []).map((id) => cms.get(String(id))).filter((c) => !!c && c.uservisible !== false).map((c) => {
      // "module" is the plain name (assign); "modname" is its translation on newer versions.
      const id = Number(c!.id), modname = String(c!.module ?? c!.modname ?? "label"), name = tidy(decodeEntities(c!.name ?? ""));
      return {
        id, name, modname, ...(linkOfText(c!.url) ? { url: c!.url } : {}), ...(c!.visible === false ? { visible: 0 } : {}),
        ...(modname === "resource" ? { contents: [{ filename: name, fileurl: `${siteUrl}/mod/resource/view.php?id=${id}&redirect=1` }] } : {}),
      };
    }),
  }));
}
const linkOfText = (u?: string) => !!u && /^https?:\/\//i.test(u);

/* ---------- grades ---------- */

/** The first number of a cell: "85.00", "85,5 %", "‎92.00 (A)". Null for "-" and for letters. */
export function readNumber(s: string): number | null {
  const m = /-?\d+(?:[.,]\d+)?/.exec(tidy(s).replace(/(\d)[,](\d{3})(?=[.,])/g, "$1$2"));
  return m ? Number(m[0].replace(",", ".")) : null;
}
export function parseGrades(doc: Document, base: string): GradeItem[] {
  const table = doc.querySelector("table.user-grade");
  if (!table) return [];
  const out: GradeItem[] = [];
  let last: GradeItem | null = null, top = Infinity;
  for (const tr of table.querySelectorAll("tr")) {
    const head = [...tr.children].find((c) => /\bcolumn-itemname\b/.test(c.className) || /^row_\d+/.test(c.id));
    const id = Number(/^row_(\d+)/.exec(head?.id ?? "")?.[1] ?? 0);
    if (!head || !id) continue; // column titles and the names of categories
    const cell = (n: string) => [...tr.children].find((c) => c.classList.contains(`column-${n}`)) ?? [...tr.children].find((c) => new RegExp(`(^| )${n}$`).test(c.getAttribute("headers") ?? "")) ?? null;
    const link = [...head.querySelectorAll('a[href*="/mod/"]')].map((a) => linkOf(a, base)).find((u) => /\/mod\/\w+\/(view|grade|index)\.php/.test(u ?? ""));
    const total = /\bbagg[tb]\b/.test(head.className);
    const name = textOf(head.querySelector(".gradeitemheader")) || textOf(head);
    const range = tidy(cell("range")?.textContent ?? "").split(/\s*[–—]\s*|(?<=\d)\s*-\s*(?=\d)/).map(readNumber);
    const shown = textOf(cell("grade")), percent = textOf(cell("percentage")), weight = textOf(cell("weight"));
    const max = range[1] ?? 100, min = range[1] == null ? 0 : range[0] ?? 0, pct = readNumber(percent);
    const wordy = /[A-Za-z\u0590-\u05ff]/.test(shown) && !/^\d/.test(shown);
    const raw = shown && !wordy ? readNumber(shown) : pct !== null ? min + (pct / 100) * (max - min) : null;
    const rank = /(\d+)\s*\/\s*(\d+)/.exec(textOf(cell("rank")));
    const feedback = cleanHtml(cell("feedback"), base);
    const w = readNumber(weight);
    const item: GradeItem = {
      id, itemname: name, itemtype: total ? "category" : link ? "mod" : "manual", graderaw: raw, grademin: min, grademax: max, gradeformatted: shown || "-",
      ...(link ? { itemmodule: /\/mod\/(\w+)\//.exec(link)![1], cmid: idIn(link), iteminstance: idIn(link) } : {}),
      ...(w !== null ? { weightraw: w / 100 } : {}), ...(/dropped|הושמט/i.test(weight) ? { status: "dropped" } : {}),
      ...(percent && percent !== "-" ? { percentageformatted: percent } : {}), ...(feedback.replace(/<[^>]*>|&nbsp;|\s/g, "") ? { feedback } : {}),
      ...(readNumber(textOf(cell("average"))) !== null ? { averageformatted: textOf(cell("average")) } : {}), ...(rank ? { rank: +rank[1], numusers: +rank[2] } : {}),
    };
    out.push(item);
    // The course total is the summary row nearest the edge of the table.
    if (total) { const level = Number(/\blevel(\d+)\b/.exec(head.className)?.[1] ?? 99); if (level <= top) { top = level; last = item; } }
  }
  if (last) last.itemtype = "course";
  return out;
}

/* ---------- assignments and deadlines ---------- */

const SENT = /submitted for grading|^submitted|הוגש (למתן|לצורך|לבדיקה|לקבלת)|^הוגש/i, DRAFT = /draft|טיוט/i;
export function parseAssignments(doc: Document, base: string) {
  const out: { cmid: number; name: string; due: number; state?: "submitted" | "draft" | "graded" }[] = [];
  for (const a of doc.querySelectorAll('table a[href*="view.php?id="]')) {
    const url = linkOf(a, base), tr = a.closest("tr");
    if (!url || !/\/mod\/assign\/view\.php$/.test(new URL(url).pathname) || new URL(url).searchParams.has("action") || !tr) continue;
    const cmid = idIn(url);
    if (!cmid || out.some((x) => x.cmid === cmid)) continue;
    const cells = [...tr.children], at = cells.findIndex((c) => c.contains(a)), text = cells.slice(at + 1).map(textOf);
    const grade = text[2] ?? "", sent = text[1] ?? "";
    const state = SENT.test(sent) ? "submitted" : /\d/.test(grade) && !tr.querySelector('a[href*="action=grading"]') ? "graded" : DRAFT.test(sent) ? "draft" : undefined;
    out.push({ cmid, name: textOf(a), due: readDate(text[0] ?? ""), ...(state ? { state } : {}) });
  }
  return out;
}

export function parseUpcoming(doc: Document, base: string): Events {
  const out: Events = [];
  for (const e of doc.querySelectorAll(".event[data-event-id], [data-type='event'][data-event-id]")) {
    const id = Number(e.getAttribute("data-event-id"));
    const time = [...e.querySelectorAll('a[href*="time="]')].map((a) => idIn(linkOf(a, base), "time")).find(Boolean) ?? 0;
    const courseId = Number(e.getAttribute("data-course-id")) || idIn(linkOf(e.querySelector('a[href*="/course/view.php"]'), base));
    const act = [...e.querySelectorAll('a[href*="/mod/"]')].map((a) => linkOf(a, base)).find(Boolean);
    if (!id || !time || !courseId || out.some((x) => x.id === id)) continue;
    out.push({ id, name: textOf(e.querySelector(".name, h3")) || tidy(e.getAttribute("data-event-title") ?? ""), timesort: time, course: { id: courseId }, ...(act ? { url: act, modulename: /\/mod\/(\w+)\//.exec(act)?.[1], instance: idIn(act) } : {}) });
  }
  return out;
}

/* ---------- forums ---------- */

const NEWS = /^(announcements?|news( forum)?|(לוח )?(הודעות|מודעות)|הכרזות)/i;
export function parseForums(doc: Document, base: string, course: number) {
  const out: { id: number; course: number; type: string; name: string }[] = [];
  for (const a of doc.querySelectorAll('a[href*="view.php?f="]')) {
    const url = linkOf(a, base), id = idIn(url, "f"), name = textOf(a);
    if (!id || !name || /^\d+$/.test(name) || a.closest(".unread") || out.some((f) => f.id === id)) continue; // the number of discussions links there too
    out.push({ id, course, name, type: NEWS.test(name) ? "news" : "general" });
  }
  return out;
}
const stamp = (el: Element | null | undefined) => {
  const t = el?.querySelector("time[data-timestamp], time[datetime]") ?? (el?.matches("time") ? el : null);
  const n = Number(t?.getAttribute("data-timestamp"));
  if (n) return n;
  const iso = Date.parse(t?.getAttribute("datetime") ?? "");
  return Number.isFinite(iso) ? Math.floor(iso / 1000) : readDate(textOf(t ?? el));
};
export function parseDiscussions(doc: Document, base: string): RawDiscussion[] {
  const out: RawDiscussion[] = [];
  for (const tr of doc.querySelectorAll('[data-region="discussion-list-item"], tr.discussion')) {
    const a = [...tr.querySelectorAll('a[href*="discuss.php?d="]')].find((x) => textOf(x) || x.getAttribute("title"));
    const d = Number(tr.getAttribute("data-discussionid")) || idIn(linkOf(a, base), "d");
    if (!d || !a || out.some((x) => x.discussion === d)) continue;
    const by = tr.querySelector("td.author, .author"), end = [...tr.querySelectorAll("td.lastpost, .lastpost")].pop() ?? [...tr.querySelectorAll("time")].pop();
    const created = stamp(by), modified = stamp(end) || created;
    const who = [...(by?.querySelectorAll(".author-info div, a") ?? [])].map(textOf).find((x) => x && !readDate(x));
    out.push({ id: d, discussion: d, name: textOf(a) || a.getAttribute("title")!, userfullname: who ?? textOf(by), created: created || modified, timemodified: modified, numreplies: readNumber(textOf(tr.querySelector("td.replies, .replies"))) ?? 0, pinned: !!tr.querySelector('.pinned, [data-region="pinned-label"]:not([hidden])') || tr.classList.contains("pinned") });
  }
  return out;
}
export function parsePosts(doc: Document, base: string): Posts {
  const out: Posts = [], box = "article[data-post-id], .forumpost[data-post-id], div.forumpost[id^='p']";
  const num = (e: Element) => Number(e.getAttribute("data-post-id") ?? /^p(\d+)/.exec(e.id)?.[1] ?? 0);
  for (const e of doc.querySelectorAll(box)) {
    const id = num(e);
    if (!id || out.some((p) => p.id === id)) continue;
    const mine = (q: string) => [...e.querySelectorAll(q)].find((x) => num(x.closest(box)!) === id);
    let up = e.parentElement?.closest(box);
    while (up && num(up) === id) up = up.parentElement?.closest(box);
    out.push({
      id, parentid: up ? num(up) : 0, subject: textOf(mine('[data-region-content="forum-post-core-subject"], .subject, h3, h4')),
      message: cleanHtml(mine(".post-content-container, .posting"), base), timecreated: stamp(mine("time") ?? mine(".author")),
      author: { fullname: textOf(mine('header a[href*="/user/"], .author a, a[href*="/user/view.php"]')) }, capabilities: { reply: false },
      attachments: [...e.querySelectorAll('a[href*="/mod_forum/attachment/"]')].filter((a) => num(a.closest(box)!) === id && textOf(a)).map((a) => ({ filename: textOf(a), fileurl: viewable(linkOf(a, base) ?? "") })).filter((x) => x.fileurl),
    });
  }
  return out;
}

export function parseBlocks(doc: Document, base: string) {
  return [...doc.querySelectorAll(".block[data-block], .block[class*='block_']")].map((b, i) => ({
    instanceid: Number(b.getAttribute("data-instance-id")) || i, name: b.getAttribute("data-block") ?? /\bblock_(\w+)/.exec(b.className)?.[1] ?? "",
    contents: { title: textOf(b.querySelector(".card-title, .header h2, h2, h3, h5")), content: cleanHtml(b.querySelector(".content, .card-text") ?? b, base) },
  }));
}

/* ---------- the client ---------- */

export class SessionClient extends MoodleClient {
  private pages = new Map<string, Promise<{ doc: Document; url: string }>>();
  /** Courses found closed to students while reading. */
  readonly closed = new Set<number>();
  private work = new Map<number, ReturnType<typeof parseAssignments>[number]>();
  constructor(private site: string, private me: { userId: number; fullname: string }) { super({ siteUrl: site, token: "" }); }

  /** The same page is often needed twice in one sync (roles and materials). */
  private page(path: string) {
    const url = `${this.site}${path}`;
    if (!this.pages.has(url)) {
      const p = sessionHtml(this.site, url).then((r) => ({ doc: parsePage(r.html), url: r.url }));
      this.pages.set(url, p);
      p.catch(() => this.pages.delete(url));
    }
    return this.pages.get(url)!;
  }

  async call<T = any>(fn: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!/^(core_calendar_get_action_events_by_timesort|mod_forum_get_discussion_posts)$/.test(fn)) throw unsupported();
    return await sessionAjax(this.site, fn, params) as T;
  }
  /** Moodle's function first; when this version doesn't have it (or answers nonsense), the next way. A lost login ends it all. */
  private async either<T>(...ways: (() => Promise<T>)[]): Promise<T> {
    let err: unknown;
    for (const w of ways) {
      try { return await w(); }
      catch (e) { if (isAuthError(e) || (e instanceof MoodleError && ["cors", "no_extension"].includes(e.code ?? ""))) throw e; err = e; }
    }
    throw err;
  }

  siteInfo(): ReturnType<MoodleClient["siteInfo"]> { return Promise.resolve({ userid: this.me.userId, fullname: this.me.fullname, sitename: "", lang: "", siteurl: this.site, functions: [] }); }

  courses(_userid: number): ReturnType<MoodleClient["courses"]> {
    const list = (classification: string) => async () => {
      const r = await sessionAjax(this.site, "core_course_get_enrolled_courses_by_timeline_classification", { classification, limit: 0, offset: 0, sort: "fullname" }) as { courses?: { id: number; shortname?: string; fullname: string; startdate?: number; enddate?: number; coursecategory?: string }[] };
      if (!Array.isArray(r?.courses)) throw new MoodleError("BAD_ANSWER");
      return r.courses.map((c) => ({ id: c.id, shortname: c.shortname || c.fullname, fullname: c.fullname, startdate: c.startdate, enddate: c.enddate, categoryname: c.coursecategory }));
    };
    // "allincludinghidden" also has the courses the student hid from their dashboard.
    return this.either(list("allincludinghidden"), list("all"), async () => {
      const seen = new Map<number, { id: number; shortname: string; fullname: string }>();
      let ok = false;
      for (const path of ["/my/courses.php", "/my/"]) {
        try { const { doc, url } = await this.page(path); ok = true; for (const c of parseCourses(doc, url)) if (!seen.has(c.id)) seen.set(c.id, c); }
        catch (e) { if (isAuthError(e)) throw e; } // no "My courses" page before Moodle 4
      }
      if (!ok) throw new MoodleError("CORS_OR_NETWORK", "cors");
      return [...seen.values()];
    });
  }

  /**
   * The course page was read in this sync, shows the whole course, and has nothing of this kind: no need to ask for its list.
   * Any doubt (sections on pages of their own, a nearly empty page) means asking.
   */
  private async none(courseid: number, kind: string): Promise<boolean> {
    const had = this.pages.get(`${this.site}/course/view.php?id=${courseid}`);
    if (!had) return false;
    try {
      const { doc, url } = await had, all = parseCoursePage(doc, url, this.site), mods = all.flatMap((s) => s.modules);
      if (mods.length < 3 || all.filter((s) => s.modules.length).length < all.length / 2) return false;
      if (doc.querySelector('a[href*="course/view.php"][href*="&section="]')) return false;
      return !mods.some((m) => m.modname === kind) && !doc.querySelector(`a[href*="/mod/${kind}/view.php"]`);
    } catch { return false; }
  }

  async contents(courseid: number): Promise<Contents> {
    const { doc, url } = await this.page(`/course/view.php?id=${courseid}`);
    // Not an empty course: what is already on the device stays.
    if (isClosedCourse(doc)) { this.pages.delete(`${this.site}/course/view.php?id=${courseid}`); throw courseClosed(); }
    let out = parseCoursePage(doc, url, this.site);
    // Tiles, one section per page and similar: the page shows only part, Moodle's own list has the rest.
    if (out.reduce((n, s) => n + s.modules.length, 0) < 3 || out.filter((s) => s.modules.length).length < out.length / 2) {
      try {
        const all = fromState(String(await sessionAjax(this.site, "core_courseformat_get_state", { courseid })), this.site);
        const had = new Map(out.flatMap((s) => s.modules).map((m) => [m.id, m]));
        if (all.reduce((n, s) => n + s.modules.length, 0) > had.size) out = all.map((s) => ({ ...s, modules: s.modules.map((m) => had.get(m.id) ?? m) }));
      } catch (e) { if (isAuthError(e)) throw e; } // before Moodle 4: what the page shows
    }
    const folders = out.flatMap((s) => s.modules).filter((m) => m.modname === "folder" && !m.contents?.length).slice(0, 40);
    await pool(folders, 3, async (m) => {
      try { const p = await this.page(`/mod/folder/view.php?id=${m.id}`); m.contents = parseFolder(p.doc, p.url); }
      catch (e) { if (isAuthError(e)) throw e; }
    });
    this.pages.delete(`${this.site}/course/view.php?id=${courseid}`); // next time, fresh
    return out;
  }
  async courseBlocks(courseid: number): ReturnType<MoodleClient["courseBlocks"]> { const { doc, url } = await this.page(`/course/view.php?id=${courseid}`); return { blocks: parseBlocks(doc, url) }; }

  async assignments(courseids: number[]): ReturnType<MoodleClient["assignments"]> {
    const courses: Awaited<ReturnType<MoodleClient["assignments"]>>["courses"] = [];
    await pool(courseids, 4, async (id) => {
      try {
        if (await this.none(id, "assign")) { courses.push({ id, assignments: [] }); return; }
        const { doc, url } = await this.page(`/mod/assign/index.php?id=${id}`), list = parseAssignments(doc, url);
        for (const a of list) this.work.set(a.cmid, a);
        courses.push({ id, assignments: list.map((a) => ({ id: a.cmid, cmid: a.cmid, name: a.name, intro: "", duedate: a.due })) });
      } catch (e) { if (isAuthError(e)) throw e; }
    });
    if (courseids.length && !courses.length) throw new MoodleError("NO_ANSWER");
    return { courses };
  }
  async submissionStatus(assignid: number): ReturnType<MoodleClient["submissionStatus"]> {
    const s = this.work.get(assignid)?.state;
    return s === "graded" ? { lastattempt: { gradingstatus: "graded" } } : { lastattempt: { submission: { status: s } } };
  }

  async actionEvents(from: number, to: number): ReturnType<MoodleClient["actionEvents"]> {
    const inTime = (list: Events) => list.filter((e) => e.timesort >= from && e.timesort <= to);
    const r = await this.either(
      () => super.actionEvents(from, to),
      async () => {
        const events: Events = [];
        for (let d = new Date(from * 1000), n = 0; n < 5 && d.getTime() <= to * 1000; d = new Date(d.getFullYear(), d.getMonth() + 1, 1), n++) {
          const m = await sessionAjax(this.site, "core_calendar_get_calendar_monthly_view", { year: d.getFullYear(), month: d.getMonth() + 1 }) as { weeks?: { days?: { events?: (Events[number] & { timestart?: number })[] }[] }[] };
          if (!Array.isArray(m?.weeks)) throw new MoodleError("BAD_ANSWER");
          for (const e of m.weeks.flatMap((w) => w.days ?? []).flatMap((x) => x.events ?? [])) if (e.modulename && !events.some((x) => x.id === e.id)) events.push({ ...e, timesort: e.timesort ?? e.timestart ?? 0 });
        }
        return { events, variant: "month" };
      },
      async () => { const { doc, url } = await this.page("/calendar/view.php?view=upcoming"); return { events: parseUpcoming(doc, url), variant: "page" }; },
    );
    // The number by which an assignment is known here is its page's.
    return { ...r, events: inTime(r.events).map((e) => (e.modulename === "assign" && idIn(e.url) ? { ...e, instance: idIn(e.url) } : e)) };
  }

  async gradeItems(courseid: number, userid: number): ReturnType<MoodleClient["gradeItems"]> {
    const { doc, url } = await this.page(`/grade/report/user/index.php?id=${courseid}`);
    return { usergrades: [{ courseid, userid, gradeitems: parseGrades(doc, url) }] };
  }

  async forumsByCourses(courseids: number[]): ReturnType<MoodleClient["forumsByCourses"]> {
    const out: Awaited<ReturnType<MoodleClient["forumsByCourses"]>> = [];
    await pool(courseids, 4, async (id) => {
      try { if (await this.none(id, "forum")) return; const { doc, url } = await this.page(`/mod/forum/index.php?id=${id}`); out.push(...parseForums(doc, url, id)); }
      catch (e) { if (isAuthError(e)) throw e; }
    });
    return out;
  }
  async forumDiscussions(forumid: number, perpage = 15): Promise<RawDiscussion[]> {
    const { doc, url } = await this.page(`/mod/forum/view.php?f=${forumid}`), list = parseDiscussions(doc, url).slice(0, perpage);
    // The list has no text. Read it for new or changed ones, the newest first.
    const { db } = await import("../db/db");
    const had = new Map((await db.discussions.where("forumId").equals(forumid).toArray().catch(() => db.discussions.filter((x) => x.forumId === forumid).toArray())).map((x) => [x.discussionId, x]));
    const need = list.filter((d) => { const h = had.get(d.discussion); if (h?.message && h.modified === d.timemodified) { d.message = h.message; return false; } return true; }).slice(0, 6);
    await pool(need, 2, async (d) => {
      try { const { posts } = await this.discussionPosts(d.discussion); d.message = (posts.find((p) => !p.parentid) ?? posts[0])?.message; }
      catch (e) { if (isAuthError(e)) throw e; }
    });
    return list;
  }
  async discussionPosts(discussionid: number): ReturnType<MoodleClient["discussionPosts"]> {
    const r = await this.either(
      () => super.discussionPosts(discussionid),
      async () => { const { doc, url } = await this.page(`/mod/forum/discuss.php?d=${discussionid}`); return { posts: parsePosts(doc, url) }; },
    );
    if (!Array.isArray(r?.posts)) throw new MoodleError("BAD_ANSWER");
    return { posts: r.posts.map((p) => ({ ...p, message: cleanHtml(parsePage(p.message ?? "").body, this.site), capabilities: { reply: false } })) };
  }

  /** Not shown on the pages; the course page itself tells students and staff apart (below). */
  async myCourseProfiles(): ReturnType<MoodleClient["myCourseProfiles"]> { return []; }
  async administrationOptions(courseids: number[]): ReturnType<MoodleClient["administrationOptions"]> {
    const courses: Awaited<ReturnType<MoodleClient["administrationOptions"]>>["courses"] = [];
    await pool(courseids, 4, async (id) => {
      try {
        const { doc } = await this.page(`/course/view.php?id=${id}`);
        if (isClosedCourse(doc)) { this.closed.add(id); return; }
        const staff = !!doc.querySelector('input[name="setmode"], form[action*="/editmode.php"], a[href*="/course/edit.php"], a[href*="/grade/report/grader/"], .singlebutton input[name="edit"], a[href*="/course/view.php"][href*="edit=on"]');
        courses.push({ id, options: [{ name: "update", available: staff }] });
      } catch (e) { if (isAuthError(e)) throw e; }
    });
    return { courses };
  }

  fileUrl(fileurl: string) { return viewable(new URL(fileurl).href); }
  /** Through the extension, with the student's login. Only this Moodle's files; anything else is a normal link. */
  async bytes(fileurl: string, o: { signal?: AbortSignal; onProgress?: (got: number, total: number) => void } = {}) { return sessionFile(this.site, this.fileUrl(fileurl), { maxBytes: MAX_FILE, ...o }); }
  async file(fileurl: string): Promise<Blob> { const f = await this.bytes(fileurl); return new Blob([f.bytes], { type: f.type }); }
  async uploadDraft(): Promise<number> { throw unsupported(); }
}

/** The whole-course ZIP, one file at a time through the extension. */
export const sessionLoader = (client: MoodleClient) => async (f: { url: string }, signal: AbortSignal, onBytes?: (got: number) => void): Promise<Uint8Array> => {
  if (!(client instanceof SessionClient)) throw unsupported();
  try { return (await client.bytes(f.url, { signal, onProgress: onBytes })).bytes; }
  catch (e) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (isAuthError(e)) throw new SubmissionError("expired");
    if (e instanceof ExtensionFileError) throw new SubmissionError(e.code === "TOO_BIG" ? "tooBig" : "missing");
    if (e instanceof MoodleError && e.message === "HTTP_404") throw new SubmissionError("missing");
    throw e;
  }
};
