/**
 * Lecture recordings (mostly Panopto) in a Moodle course. Pure functions, tested in tests/recordings.test.ts.
 *
 * Panopto shows up in Moodle in three ways:
 * 1. An activity or link inside a section (an LTI "external tool", a URL resource, or the Panopto
 *    activity plugins). core_course_get_contents already returns these.
 * 2. The Panopto block on the course page (often shown as its own button or area). core_block_get_course_blocks
 *    tells whether it is there, and its content sometimes includes the direct link to the course's folder.
 * 3. An external tool placed in the course menu (Moodle 4.3+), listed on the course's "LTI External tools" page.
 *
 * Other hosts are recognised by address (VIDEO_HOSTS): Zoom cloud recordings, Haifa's mwzoom sites,
 * Kaltura / MediaSpace, YouTube, Vimeo, Microsoft Stream, Echo360, YuJa, Mediasite, Vidgrid, and video
 * files uploaded to the course. The list is a heuristic: a host that is not on it is missed, not mislabelled.
 *
 * Opening goes through the browser: Moodle refuses automatic login for anything but its own app, so an
 * LTI link logs in to Panopto with the Moodle session in this browser (one Moodle sign-in if needed).
 */
export interface ModuleLike { id: number; name: string; modname: string; url?: string; files?: { fileurl: string; mimetype?: string; filename?: string }[] }
export interface SectionLike { name: string; modules: ModuleLike[] }
export interface Recording { id: string; name: string; href: string; section: string; direct: boolean; panopto: boolean; /** Short host label ("Zoom", "YouTube"…), "video" for an uploaded file. */ host?: string }

const PANOPTO = /panopto|פנופטו/i;
const RECORDING = /recording|הקלט|lecture capture|צילומי הרצא/i;
const LINK_MODS = new Set(["lti", "url", "page", "panopto", "panoptosubmission", "zoom", "kalvidres", "kalvidassign", "resource"]);

/** Video and recording hosts, by address. Order matters: the first match names the host. */
const VIDEO_HOSTS: [RegExp, string][] = [
  [/panopto/i, "Panopto"],
  [/\/\/mwzoom\d*\.haifa\.ac\.il/i, "Zoom"],
  [/\bzoom\.us\/rec\b|\bzoom\.us\/recording/i, "Zoom"],
  [/kaltura|mediaspace|\/kalvid/i, "Kaltura"],
  [/(?:youtube\.com\/(?:watch|playlist|live|embed|shorts)|youtu\.be\/)/i, "YouTube"],
  [/vimeo\.com\/\d|player\.vimeo\.com/i, "Vimeo"],
  [/microsoftstream\.com|\/_layouts\/15\/stream\.aspx|web\.microsoftstream/i, "Stream"],
  [/echo360/i, "Echo360"],
  [/yuja\.com/i, "YuJa"],
  [/mediasite/i, "Mediasite"],
  [/vidgrid/i, "Vidgrid"],
];
/** Sites and links the student marked as recordings (see recordingHosts.ts, which keeps this up to date). */
export interface Learned { hosts: string[]; links: string[]; /** Links the student said are not recordings. */ not?: string[] }
let learned: Learned = { hosts: [], links: [] };
export const setLearned = (l: Learned) => { learned = l; };
const learnedHost = (url?: string): string | undefined => {
  if (!url || (!learned.hosts.length && !learned.links.length)) return undefined;
  try { const h = new URL(url).hostname.toLowerCase(); return learned.links.includes(url) || learned.hosts.includes(h) ? h.replace(/^www\./, "") : undefined; } catch { return undefined; }
};
export function videoHost(url?: string): string | undefined {
  if (!url) return undefined;
  return VIDEO_HOSTS.find(([re]) => re.test(url))?.[1];
}
const isVideoFile = (m: ModuleLike) => (m.modname === "resource" || m.modname === "folder") && !!m.files?.some((f) => /^video\//i.test(f.mimetype ?? "") || /\.(mp4|m4v|webm|mov|mkv)$/i.test(f.filename ?? ""));

const isHttp = (u?: string) => !!u && /^https?:\/\//i.test(u);
/** The external address of a URL resource; Moodle adds its token to file links, never to these. */
const externalOf = (m: ModuleLike) => m.files?.map((f) => f.fileurl).find((u) => isHttp(u) && !/\/webservice\/pluginfile\.php|\/pluginfile\.php/.test(u));

/** Where a link goes, for marking it as a recording; undefined for files and activities that are not links. */
export const linkOf = (m: ModuleLike): string | undefined => (LINK_MODS.has(m.modname) && m.modname !== "resource" ? [externalOf(m), m.url].find(isHttp) : undefined);

/* What a link without a known video address most likely is: words for and against, in its name, its address and its section's name. */
const VIDEO_WORD = /הוקלט|(?<![א-ת])צפו(?![א-ת])|צילום ה(?=הרצא|שיעור|תרגול)|\bclips?\b|\bplayback\b|הקלט|מוקלט|מצולמ|מצולם|וידאו|סרט(?:ון|וני|ונים|ים)|צפי(?:יה|ה|ית)|צילומי|\bvod\b|\bvideos?\b|\brecord(?:ed|ings?)\b|\bwatch\b|\bscreencasts?\b|\bwebcasts?\b|lecture capture|\.mp4\b/i;
const DOC_WORD = /מצגת|מצגות|שקפ|שקופי|(?<![א-ת])דפ?ף?(?:י)? |סילבוס|פתרו[נן]|נוסח|סיכו[מם]|קריא|מאמר|הוראות|הנחיות|הגש|שאלו[נן]|טופס|אתר|פורום|קבוצת|מטלה|להורד|הורדה|\bslides?\b|\bnotes?\b|\bsheets?\b|syllabus|solutions?|\breading\b|\barticle\b|instructions?|assignment|\bforum\b|\bform\b|\bquiz\b|website|\bdownloads?\b|\bcode\b|(?<![א-ת])קוד(?![א-ת])/i;
/** About videos, not a video: how to watch, what to hand in, forms, tools. */
const ABOUT_VIDEO = /הוראות|הנחיות|נהלי|מדיניות|(?<![א-ת])(?:איך|כיצד)(?![א-ת])|תוכנ[הת]|דרישות|הגש[הת]|הכנת|בקש[הת]|אישור|טופס|תדמית|תמלול|עזרה|(?<![א-ת])(?:כלי|מערכת)(?![א-ת])|^\s*(?:מצגת|סיכום|שקפי|שקופיות|דף)(?![א-ת])|\b(?:how to|instructions?|software|template|rubric|policy|transcript|request|report|form|player|editing|slides|help|your|assignment|project)\b/i;
const LESSON = /הרצא[הו]|תרגול|שיעור|מפגש|(?<![א-ת])חלק |שבוע|\blectures?\b|\blec\b|\btutorials?\b|\blessons?\b|\brecitations?\b|\bweek\b|\bclass\b|\bpart\b/i;
const SOON = /יעלו|יעלה|יועל|יפורסמ|בהמשך|בקרוב|עדכו[נן]|לגבי|מדיניות|נהלי|נוהל|will be|coming soon|policy|about the/i;
/** An address that is surely a document or a live meeting, and one that smells of video. */
const NOT_VIDEO_AT = /docs\.google\.com\/(?:document|presentation|spreadsheets|forms)|forms\.(?:gle|office)|:[pwxbon]:\/|1drv\.ms\/[pwxbo]\/|\.(?:pdf|docx?|pptx?|xlsx?|zip|ipynb)(?:$|\?)|zoom\.us\/(?:j|my|w|s)\/|meet\.google|teams\.(?:microsoft|live)\.com\/(?:l\/meetup|meet)/i;
const VIDEO_AT = /\/\/(?:player|video|videos|media|vod|stream|streaming)\.|:v:\/|1drv\.ms\/v\/|\/(?:vod|videos?|watch|recordings?)\//i;
/** Three or more: a recording. */
function likely(m: ModuleLike, section: string, at: string, siblings: boolean): number {
  if (NOT_VIDEO_AT.test(at)) return -9;
  const name = `${m.name} `;
  if (m.modname === "page" && SOON.test(name)) return -9;
  return (VIDEO_WORD.test(name) ? 4 : 0) - (VIDEO_WORD.test(name) && ABOUT_VIDEO.test(name) ? 6 : DOC_WORD.test(name) ? (VIDEO_WORD.test(name) ? 1 : 3) : 0) + (m.modname !== "page" ? (VIDEO_WORD.test(section) ? 3 : 0) + (VIDEO_AT.test(at) ? 2 : 0) + (LESSON.test(name) ? 1 : 0) + (siblings ? 2 : 0) : 0);
}
/** "הרצאה 4 חלק ב" and "הרצאה 4 חלק ג" have the same shape. */
const shape = (n: string) => n.replace(/\d+|(?<![א-ת])[א-י]['׳]?(?![א-ת])/g, "#").trim().toLowerCase();

export function findRecordings(sections: SectionLike[]): Recording[] {
  const out: Recording[] = [];
  for (const s of sections) {
    const sure = new Map<string, number>(); // names of links here that are recordings by their address
    for (const m of s.modules) if (videoHost(externalOf(m)) && !NOT_VIDEO_AT.test(externalOf(m)!)) sure.set(shape(m.name), (sure.get(shape(m.name)) ?? 0) + 1);
    for (const m of s.modules) {
    const ext = externalOf(m);
    const text = `${m.name} ${m.url ?? ""} ${ext ?? ""} ${m.modname}`;
    const panopto = PANOPTO.test(text) || m.modname.startsWith("panopto");
    const extHost = videoHost(ext);
    const file = isVideoFile(m);
    const mark = learnedHost(linkOf(m));
    const host = panopto ? "Panopto" : extHost ?? videoHost(m.url) ?? (m.modname.startsWith("kal") ? "Kaltura" : m.modname === "zoom" ? "Zoom" : file ? "video" : mark);
    const named = !panopto && !host && LINK_MODS.has(m.modname) && m.modname !== "resource" && likely(m, s.name, ext ?? "", (sure.get(shape(m.name)) ?? 0) > 1) >= 3;
    if (!panopto && !host && !named) continue;
    if (m.modname === "zoom" && !RECORDING.test(m.name) && !mark) continue; // a Zoom meeting activity, not a recording
    // A URL resource pointing at a video host opens it directly; LTI, plugins and files go through Moodle.
    const direct = !!ext && (!panopto || PANOPTO.test(ext)) && !file;
    const href = direct ? ext! : m.url;
    if (!isHttp(href) || (learned.not?.length && [ext, m.url].some((u) => !!u && learned.not!.includes(u)))) continue;
    out.push({ id: `m${m.id}`, name: m.name, href: href!, section: s.name, direct, panopto, host });
    }
  }
  return out;
}

export interface BlockLike { name?: string; blockname?: string; contents?: { title?: string; content?: string } }

/** Panopto links in the course blocks: whether the block is there, and any direct links in its content. */
export function panoptoFromBlocks(blocks: BlockLike[]): { hasBlock: boolean; links: { title: string; href: string }[] } {
  const pano = blocks.filter((b) => /panopto|פנופטו|kaltura|zoom|recording|הקלט/i.test(`${b.name ?? ""} ${b.blockname ?? ""} ${b.contents?.title ?? ""}`));
  const links: { title: string; href: string }[] = [];
  const seen = new Set<string>();
  for (const b of pano) {
    const html = b.contents?.content ?? "";
    for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1].replace(/&amp;/g, "&");
      if (!isHttp(href) || !videoHost(href) || seen.has(href)) continue;
      seen.add(href);
      links.push({ title: m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() || "Panopto", href });
    }
  }
  return { hasBlock: pano.length > 0, links: links.slice(0, 10) };
}

/** The course page in Moodle, and its "LTI External tools" page (tools placed in the course menu, Moodle 4.3+). */
export const coursePageUrl = (site: string, moodleId: number) => `${site.replace(/\/+$/, "")}/course/view.php?id=${moodleId}`;
export const courseToolsUrl = (site: string, moodleId: number) => `${site.replace(/\/+$/, "")}/mod/lti/coursetools.php?id=${moodleId}`;

/** Panopto portals seen in links (scheme + host), most used first. The portal home lists every folder the student can see. */
export function panoptoPortals(hrefs: string[]): string[] {
  const n = new Map<string, number>();
  for (const h of hrefs) {
    try {
      const u = new URL(h);
      if (u.protocol === "https:" && /(^|\.)panopto\.(com|eu)$|panopto\./i.test(u.hostname) && /panopto/i.test(u.hostname)) n.set(u.origin, (n.get(u.origin) ?? 0) + 1);
    } catch { /* not a URL */ }
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([o]) => o);
}

export interface CourseRecordings { courseId: string; items: Recording[]; blockLinks: { title: string; href: string }[]; hasBlock: boolean }
/** Everything found for one course: section links plus the Panopto block. */
export function courseRecordings(courseId: string, sections: SectionLike[], block?: { hasBlock: boolean; links: { title: string; href: string }[] } | null): CourseRecordings {
  return { courseId, items: findRecordings(sections), blockLinks: block?.links ?? [], hasBlock: !!block?.hasBlock };
}
