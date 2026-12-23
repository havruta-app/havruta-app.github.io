/** The campus maps that Havruta draws by itself (public/campus-packs/<id>/map.json, made by tools/campus-map/build.py). */
import { once, swr } from "./data";
import type { CampusId, Text2 } from "./types";

export type Building = [he: string | 0, en: string | 0, shape: number[]];
export interface Site { id: string; name: Text2; w: number; h: number; area: number[][]; buildings: Building[]; ways: [kind: number, line: number[]][];
  /** Only on small and city campuses: the nameless houses around, and street names (where, angle, and how much of the street is straight there). */
  around?: number[][]; streets?: [he: string | 0, en: string | 0, x: number, y: number, angle: number, length: number][] }
export interface CampusMapFile { v: 1; id: CampusId; source: { name: string; url: string }; sites: Site[] }
export function readMap(x: unknown, id: CampusId): CampusMapFile | null {
  const m = x as CampusMapFile | null;
  return m?.v === 1 && m.id === id && Array.isArray(m.sites) && m.sites.length > 0 && /^https:\/\//.test(m.source?.url ?? "") ? m : null;
}
export const loadMap = (id: CampusId): Promise<CampusMapFile | null> => once(`map:${id}`, async () => readMap(await swr(`campus-packs/${id}/map.json`), id));

/** x,y,dx,dy… → an SVG path. */
export const pathOf = (q: number[], close: boolean) => { let d = `M${q[0]} ${q[1]}`; if (q.length > 2) d += `l${q.slice(2).join(" ")}`; return close ? `${d}z` : d; };
export function centre(q: number[]) {
  let x = q[0], y = q[1], x0 = x, x1 = x, y0 = y, y1 = y;
  for (let i = 2; i < q.length; i += 2) { x += q[i]; y += q[i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
}

const plain = (s: string) => s.toLowerCase().replace(/דייוס/g, "דייויס").replace(/אמדו/g, "אמאדו").replace(/משפ(?=\s|$)/g, "משפטים").replace(/מדמ["״']?ח/g, "מדעי המחשב").replace(/["'״׳`´’]/g, "").split(/[^\p{L}\d]+/u).filter(Boolean);
const bare = (w: string) => (w.length > 4 ? w.replace(/^[להב]/, "") : w);
// Words that many buildings share: they never decide on their own.
const COMMON = new Set("בניין בנין הבניין בית ביהס ביס ספר הספר אולם אולמות כיתות כתות כיתה חדר אודיטוריום מרכז מכון המכון הפקולטה פקולטה מחלקה המחלקה הנדסה הנדסת הנד הנ מדעי מדע מדעים נתונים מחשב מחשבים המחשב הנתונים חדש ישן אגף קומה קמפוס עש ע״ש building hall room".split(" ").flatMap((w) => [w, bare(w)]));
const wordsOf = (s: string) => plain(s).map(bare);
/** A few letters are enough while typing. */
export const matches = (b: Building, q: string) => { const want = plain(q), all = `${b[0] || ""} ${b[1] || ""}`, there = [...plain(all), ...wordsOf(all)]; return want.length > 0 && want.every((w) => there.some((x) => x.startsWith(w))); };
/** The building a timetable names ("טאוב- מדמ״ח 1"). null when it is not clear: a wrong place is worse than none. */
export function findBuilding(m: CampusMapFile, where: string): { site: Site; at: number } | null {
  const ws = [...new Set(wordsOf(where.replace(/\d+/g, " ")))].filter((w) => w.length > 2), real = ws.filter((w) => !COMMON.has(w));
  if (!real.length) return null;
  let best: { site: Site; at: number; score: number; name: string } | null = null, tie = false;
  for (const site of m.sites) site.buildings.forEach((b, at) => {
    if (!b[0]) return;
    const there = new Set(wordsOf(b[0])), hit = real.filter((w) => there.has(w)).length;
    if (!hit || (hit < real.length && !(hit >= 2 && hit * 3 >= real.length * 2))) return;
    // Fewest words left over wins: "רבין" is the Rabin building, not a longer name that mentions it.
    const score = hit * 100 + ws.filter((w) => there.has(w)).length * 10 - there.size;
    if (!best || score > best.score) { best = { site, at, score, name: b[0] }; tie = false; } else if (score === best.score && best.name !== b[0]) tie = true;
  });
  return best && !tie ? { site: (best as { site: Site }).site, at: (best as { at: number }).at } : null;
}
export const placeKey = (site: Site, at: number) => `${site.id}.${at}`;
