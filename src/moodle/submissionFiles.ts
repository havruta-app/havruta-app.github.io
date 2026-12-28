/**
 * Which files an assignment takes, by Moodle's own rules (core_form\filetypes_util), and what a file is called on screen.
 * There is no list of our own: an assignment without a restriction takes any file. The name decides, not the browser's
 * type, which is empty for .ipynb, .py, .m, .7z and many more.
 */
export interface SubmitRules {
  /** What the lecturer allows, as Moodle keeps it (".pdf", "document", "image/*"). null: anything. */
  types: string[] | null;
  /** How many files. undefined: Moodle did not say. */
  maxFiles?: number;
  /** The most one file may weigh. undefined: Moodle did not say. */
  maxBytes?: number;
  /** false: the assignment has no drafts, so saving hands it in. undefined: Moodle did not say. */
  drafts?: boolean;
}
export const ANY: SubmitRules = { types: null };

// Moodle's file groups and their extensions (lib/classes/filetypes.php).
const GROUPS: Record<string, string> = {
  archive: "7z bdoc cdoc ddoc gtar tgz gz gzip hqx rar sit tar zip",
  audio: "aac aif aiff aifc au flac m3u mp3 m4a oga ogg ra ram rm wav wma",
  document: "doc docx epub gdoc odt ott oth pdf rtf",
  html_audio: "aac flac mp3 m4a oga ogg wav",
  html_track: "vtt",
  html_video: "fmp4 mov mp4 m4v ogv webm",
  image: "ai bmp gdraw gif ico jpe jpeg jpg pct pic pict png svg svgz tif tiff",
  media_source: "m3u8 mpd",
  optimised_image: "gif jpe jpeg jpg png",
  presentation: "gslides odp otp pps ppt pptx pptm potx potm ppam ppsx ppsm pub sxi sti",
  spreadsheet: "csv gsheet ods ots xls xlsx xlsm",
  video: "3gp avi dv dif flv f4v fmp4 mov movie mp4 m4v mpeg mpe mpg ogv qt rmvb rv ts webm wmv asf",
  web_audio: "aac flac mp3 m4a oga ogg ra wav",
  web_file: "css html xhtml htm js scss",
  web_image: "gif jpe jpeg jpg png svg svgz",
  web_video: "avi flv f4v fmp4 mov mp4 m4v mpeg mpe mpg ogv qt ts webm",
  // Not a group in Moodle itself, but some sites add one by this name.
  sourcecode: "py ipynb c cc cpp cxx h hpp java kt js mjs jsx ts tsx cs go rs rb php sh m r rmd sql html css json xml yaml yml tex bib swift scala hs pl lua asm s v vhd",
};
// The types a lecturer may write as a MIME type. A type that is not here is left to Moodle.
const MIME: Record<string, string> = {
  "application/pdf": "pdf", "application/msword": "doc", "application/rtf": "rtf", "application/json": "json", "application/xml": "xml",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt pps", "application/vnd.ms-excel": "xls",
  "application/vnd.oasis.opendocument.text": "odt", "application/vnd.oasis.opendocument.presentation": "odp", "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/zip": "zip", "application/x-zip-compressed": "zip", "application/x-7z-compressed": "7z", "application/x-rar-compressed": "rar", "application/vnd.rar": "rar",
  "application/x-tar": "tar", "application/gzip": "gz tgz gzip", "application/g-zip": "gz tgz gzip", "application/x-gzip": "gz tgz gzip",
  "application/x-ipynb+json": "ipynb", "application/x-tex": "tex", "application/x-latex": "latex", "application/x-sh": "sh", "application/x-javascript": "js",
  "text/plain": "txt asc asm c cpp h hpp java m php", "text/csv": "csv", "text/html": "html htm", "text/css": "css", "text/xml": "xml", "text/rtf": "rtf", "text/markdown": "md", "text/x-python": "py",
  "image/jpeg": "jpg jpeg jpe", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg svgz", "image/tiff": "tif tiff", "image/bmp": "bmp", "image/heic": "heic", "image/vnd.adobe.photoshop": "psd",
  "audio/mp3": "mp3", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav", "audio/ogg": "ogg oga",
  "video/mp4": "mp4 m4v f4v fmp4", "video/webm": "webm", "video/quicktime": "mov qt", "video/mpeg": "mpeg mpg mpe",
};
const isMime = (t: string) => /^[-.a-z0-9]+\/(\*|[a-z0-9]+([-.+][a-z0-9]+)*)$/.test(t);

/** The lecturer's list, cleaned the way Moodle cleans it. null: no restriction. */
export function parseTypes(list?: string | null): string[] | null {
  const out = new Set<string>();
  for (const raw of (list ?? "").toLowerCase().split(/[\s,;:"']+/)) {
    if (!raw) continue;
    if (raw === "*" || raw === "*.*" || raw === "*/*") return null;
    const t = raw.replace("*.", ".");
    if (isMime(t) || Object.hasOwn(GROUPS, t)) out.add(t);
    else if (!/[*?/]/.test(t) && t.replace(/^\.+/, "")) out.add(`.${t.replace(/^\.+/, "")}`);
  }
  return out.size ? [...out] : null;
}

const split = (s: string) => s.split(" ").map((x) => `.${x}`);
/** The endings one entry stands for. Empty: a MIME type we don't know. */
function endings(type: string): string[] {
  if (type.startsWith(".")) return [type];
  if (Object.hasOwn(GROUPS, type)) return split(GROUPS[type]);
  if (!type.endsWith("/*")) return MIME[type] ? split(MIME[type]) : [];
  const family = type.slice(0, -1), group = family.slice(0, -1);
  const known = Object.entries(MIME).filter(([m]) => m.startsWith(family)).flatMap(([, e]) => split(e));
  return [...new Set([...(Object.hasOwn(GROUPS, group) ? split(GROUPS[group]) : []), ...known])];
}
/** What to show the student: every ending that is accepted (and a MIME type as it is, when we don't know its endings). */
export const acceptedList = (types: string[]): string[] => [...new Set(types.flatMap((t) => { const e = endings(t); return e.length ? e : [t]; }))];

const generic = (mime: string) => !mime || mime === "application/octet-stream";
export function isAllowed(file: { name: string; type?: string }, types: string[] | null): boolean {
  if (!types) return true;
  const name = file.name.trim().toLowerCase(), mime = (file.type ?? "").toLowerCase().split(";")[0].trim();
  if (types.some((t) => endings(t).some((e) => name.endsWith(e)))) return true;
  const mimes = types.filter(isMime);
  if (!generic(mime)) return mimes.some((t) => (t.endsWith("/*") ? mime.startsWith(t.slice(0, -1)) : mime === t));
  // Neither the name nor the browser can tell, and the lecturer named a type we don't know: Moodle decides.
  return mimes.some((t) => !endings(t).length);
}

type Config = { plugin: string; subtype: string; name: string; value: string };
export function readRules(configs?: Config[], submissiondrafts?: number): SubmitRules {
  const get = (name: string) => configs?.find((c) => c.subtype === "assignsubmission" && c.plugin === "file" && c.name === name)?.value;
  const num = (name: string) => { const n = Number(get(name)); return n > 0 ? n : undefined; };
  return { types: parseTypes(get("filetypeslist")), maxFiles: num("maxfilesubmissions"), maxBytes: num("maxsubmissionsizebytes"), drafts: submissiondrafts === undefined ? undefined : Number(submissiondrafts) === 1 };
}

export type Problem = { code: "type" | "size"; name: string } | { code: "count" };
/** What Moodle would not keep. It drops such files without a word, so they are stopped here. */
export function checkFiles(files: { name: string; type?: string; size: number }[], rules: SubmitRules): Problem[] {
  const out: Problem[] = [];
  for (const f of files) {
    if (!isAllowed(f, rules.types)) out.push({ code: "type", name: f.name });
    else if (rules.maxBytes && f.size > rules.maxBytes) out.push({ code: "size", name: f.name });
  }
  if (rules.maxFiles && files.length > rules.maxFiles) out.push({ code: "count" });
  return out;
}
/** Adds to the chosen files. Moodle keeps one file per name, so a newer one takes the older one's place. */
export const addFiles = <T extends { name: string }>(now: T[], more: T[]): T[] => { const all = new Map(now.map((f) => [f.name, f])); for (const f of more) all.set(f.name, f); return [...all.values()]; };

type Kept = { filename: string; filesize?: number };
/** The files in the submission as Moodle has it now (the team's, in a team assignment). */
export function keptFiles(s: { lastattempt?: { submission?: object; teamsubmission?: object } } | null | undefined): Kept[] {
  type Sub = { plugins?: { type: string; fileareas?: { files?: Kept[] }[] }[] };
  const last = s?.lastattempt, of = (x?: Sub) => (x?.plugins ?? []).filter((p) => p.type === "file").flatMap((p) => p.fileareas ?? []).flatMap((a) => a.files ?? []);
  const team = of(last?.teamsubmission as Sub | undefined);
  return team.length ? team : of(last?.submission as Sub | undefined);
}
/** Names Moodle left out. It may change a name a little when saving, so the number of files is what counts. */
export function missingFiles(sent: { name: string }[], kept: Kept[]): string[] {
  if (kept.length >= sent.length) return [];
  const there = new Set(kept.map((f) => f.filename)), gone = sent.filter((f) => !there.has(f.name));
  return gone.map((f) => f.name);
}

/* ---------- on screen ---------- */
export type FileKind = "notebook" | "pdf" | "presentation" | "document" | "spreadsheet" | "archive" | "image" | "audio" | "video" | "code" | "other";
const KINDS: [FileKind, RegExp][] = [
  ["notebook", /\.ipynb$/], ["pdf", /\.pdf$/],
  ["presentation", /\.(pptx?|pptm|pps[xm]?|pot[xm]|odp|otp|key|gslides)$/],
  ["document", /\.(docx?|docm|odt|ott|rtf|txt|md|markdown|pages|epub|gdoc)$/],
  ["spreadsheet", /\.(xlsx?|xls[mb]|ods|ots|csv|tsv|numbers|gsheet)$/],
  ["archive", /\.(zip|tar|gz|tgz|bz2|xz|rar|7z)$/],
  ["image", /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic|psd|ai|ico)$/],
  ["audio", /\.(mp3|wav|m4a|ogg|oga|aac|flac|wma|aiff?)$/],
  ["code", /\.(py|c|cc|cpp|cxx|h|hpp|java|kt|js|mjs|jsx|tsx?|cs|go|rs|rb|php|sh|m|r|rmd|sql|html?|css|json|xml|ya?ml|tex|bib|swift|scala|hs|pl|lua|asm|s|v|vhd)$/],
  ["video", /\.(mp4|mov|webm|mkv|avi|m4v|wmv|mpe?g)$/],
];
export const kindOfFile = (name: string): FileKind => KINDS.find(([, re]) => re.test(name.trim().toLowerCase()))?.[0] ?? "other";
/** A short label: "Jupyter", "PPTX", "TAR.GZ". Empty when the name has no ending. */
export function badgeOf(name: string): string {
  if (kindOfFile(name) === "notebook") return "Jupyter";
  return /\.(tar\.[a-z0-9]{1,4}|[a-z0-9]{1,8})$/i.exec(name.trim())?.[1].toUpperCase() ?? "";
}
export const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${+(n / 1024 / 1024).toFixed(1)} MB`);
