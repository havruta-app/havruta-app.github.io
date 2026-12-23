/**
 * The published campus files: shown from the last copy on this device at once, and refreshed behind it, so they work offline.
 * Only files of this site are read. Nothing about the student or the course is sent: the whole file comes, and the search is here.
 */
import { codeForms } from "../mail/match";
import type { CampusId, CampusManifest, HistogramRow, Histograms } from "./types";

const CACHE = "havruta-campus";
const num = (x: unknown, hi: number) => x === null || (typeof x === "number" && x >= 0 && x <= hi);
export function goodRow(r: unknown): r is HistogramRow {
  return Array.isArray(r) && r.length === 9 && /^\d{4}[abs]$/.test(String(r[0])) && ["final", "a", "b", "c"].includes(r[1]) && typeof r[2] === "number" && r[2] >= 10
    && num(r[3], r[2]) && [r[4], r[5], r[6], r[7]].every((x) => num(x, 100)) && (r[8] === 0 || (Array.isArray(r[8]) && r[8].length === 10 && r[8].every((n) => Number.isInteger(n) && n >= 0)));
}
export function readHistograms(x: unknown, id: CampusId): Histograms | null {
  const h = x as Histograms | null;
  return h?.v === 1 && h.id === id && h.courses && typeof h.courses === "object" && /^https:\/\//.test(h.source?.url ?? "") && typeof h.source.name === "string" ? h : null;
}

export async function swr(path: string): Promise<unknown> {
  const url = new URL(path, document.baseURI).toString();
  const cache = "caches" in globalThis ? await caches.open(CACHE).catch(() => null) : null;
  const old = await cache?.match(url);
  const fresh = fetch(url, { cache: "no-cache" }).then(async (r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const copy = r.clone(), json: unknown = await r.json(); // a broken answer never replaces the copy
    await cache?.put(url, copy).catch(() => {});
    return json;
  });
  if (!old) return fresh;
  fresh.catch(() => {});
  return old.json();
}

const loaded = new Map<string, Promise<unknown>>();
export const once = <T>(key: string, get: () => Promise<T>): Promise<T> => {
  let p = loaded.get(key) as Promise<T> | undefined;
  if (!p) { p = get(); loaded.set(key, p); p.catch(() => loaded.delete(key)); }
  return p;
};
export const loadHistograms = (id: CampusId): Promise<Histograms | null> => once(`h:${id}`, async () => readHistograms(await swr(`campus-packs/${id}/histograms.json`), id));
export const loadManifest = (): Promise<CampusManifest | null> => once("m", async () => { const m = (await swr("campus-packs/manifest.json")) as CampusManifest; return m?.v === 1 && m.packs ? m : null; });

/** A course's rows, newest first. Its number may be written the old way (234218) or the new (02340218). */
export function rowsFor(h: Histograms, code: string): HistogramRow[] {
  for (const f of codeForms(code)) {
    const rows = Object.hasOwn(h.courses, f) ? h.courses[f] : undefined;
    if (Array.isArray(rows)) return rows.filter(goodRow).sort((a, b) => (order(a[0]) < order(b[0]) ? 1 : order(a[0]) > order(b[0]) ? -1 : EXAM.indexOf(a[1]) - EXAM.indexOf(b[1])));
  }
  return [];
}
const EXAM = ["final", "a", "b", "c"];
const order = (s: string) => s.replace("s", "z"); // summer closes the year
