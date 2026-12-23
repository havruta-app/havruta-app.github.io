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
export interface Learned { hosts: string[]; links: string[] }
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
const isVideoFile = (m: ModuleLike) => m.modname === "resource" && !!m.files?.some((f) => /^video\//i.test(f.mimetype ?? "") || /\.(mp4|m4v|webm|mov|mkv)$/i.test(f.filename ?? ""));

const isHttp = (u?: string) => !!u && /^https?:\/\//i.test(u);
/** The external address of a URL resource; Moodle adds its token to file links, never to these. */
const externalOf = (m: ModuleLike) => m.files?.map((f) => f.fileurl).find((u) => isHttp(u) && !/\/webservice\/pluginfile\.php|\/pluginfile\.php/.test(u));

/** Where a link goes, for marking it as a recording; undefined for files and activities that are not links. */
export const linkOf = (m: ModuleLike): string | undefined => (LINK_MODS.has(m.modname) && m.modname !== "resource" ? [externalOf(m), m.url].find(isHttp) : undefined);

export function findRecordings(sections: SectionLike[]): Recording[] {
  const out: Recording[] = [];
  for (const s of sections) for (const m of s.modules) {
    const ext = externalOf(m);
    const text = `${m.name} ${m.url ?? ""} ${ext ?? ""} ${m.modname}`;
    const panopto = PANOPTO.test(text) || m.modname.startsWith("panopto");
    const extHost = videoHost(ext);
    const file = isVideoFile(m);
    const mark = learnedHost(linkOf(m));
    const host = panopto ? "Panopto" : extHost ?? videoHost(m.url) ?? (m.modname.startsWith("kal") ? "Kaltura" : m.modname === "zoom" ? "Zoom" : file ? "video" : mark);
    const named = RECORDING.test(m.name) && LINK_MODS.has(m.modname) && m.modname !== "resource";
    if (!panopto && !host && !named) continue;
    if (m.modname === "zoom" && !RECORDING.test(m.name) && !mark) continue; // a Zoom meeting activity, not a recording
    // A URL resource pointing at a video host opens it directly; LTI, plugins and files go through Moodle.
    const direct = !!ext && (!panopto || PANOPTO.test(ext)) && !file;
    const href = direct ? ext! : m.url;
    if (!isHttp(href)) continue;
    out.push({ id: `m${m.id}`, name: m.name, href: href!, section: s.name, direct, panopto, host });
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
