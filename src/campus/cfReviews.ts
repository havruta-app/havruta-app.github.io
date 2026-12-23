/**
 * Technion students' reviews from CheeseFork, which publishes them for anyone to read, without a login, and offers them
 * to other sites. One course at a time, when the student opens it: only the course number is sent. Nothing is copied to
 * our files or kept on the device, so a review removed there is gone here too. Writers' names are not shown.
 */
import { isDemo } from "../demo/mode";
import { nameWords } from "./staff";

export interface CfReview { semester: string; text: string; general: number; load: number; at: number }
export const CF_URL = "https://cheesefork.cf/";
const DOC = "https://firestore.googleapis.com/v1/projects/cheesefork-de9af/databases/(default)/documents/courseFeedback/";
const text = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000);

/** "202401" (winter 2024-25) → "2024a". */
const semester = (s: string) => { const m = /^(\d{4})0([123])$/.exec(s); return m ? `${m[1]}${"abs"[Number(m[2]) - 1]}` : ""; };
type Value = { stringValue?: string; integerValue?: string | number };
export function readReviews(doc: unknown): CfReview[] {
  const posts = (doc as { fields?: { posts?: { arrayValue?: { values?: { mapValue?: { fields?: Record<string, Value> } }[] } } } })?.fields?.posts?.arrayValue?.values;
  const rank = (v?: Value) => { const n = Number(v?.integerValue); return n >= 1 && n <= 5 ? n : 0; };
  return (Array.isArray(posts) ? posts : []).slice(-400).flatMap((p) => {
    const f = p?.mapValue?.fields ?? {}, body = text(String(f.text?.stringValue ?? ""));
    const r = { semester: semester(String(f.semester?.stringValue ?? "")), text: body, general: rank(f.generalRank), load: rank(f.difficultyRank), at: Number(f.timestamp?.integerValue) || 0 };
    return body || r.general ? [r] : [];
  }).sort((a, b) => b.at - a.at);
}

const got = new Map<string, Promise<CfReview[]>>();
export function loadReviews(code: string, get: typeof fetch = fetch): Promise<CfReview[]> {
  if (isDemo()) return import("./demoReviews").then((m) => m.demoReviews());
  if (!/^\d{8}$/.test(code)) return Promise.resolve([]);
  let p = got.get(code);
  if (!p) {
    p = get(DOC + code, { signal: AbortSignal.timeout(20_000), credentials: "omit", referrerPolicy: "no-referrer" }).then(async (r) => {
      if (r.status === 404) return []; // no reviews yet
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return readReviews(await r.json());
    });
    got.set(code, p); p.catch(() => got.delete(code));
  }
  return p;
}
export function rating(list: CfReview[]) {
  const r = list.filter((x) => x.general && x.load), avg = (f: (x: CfReview) => number) => r.reduce((a, x) => a + f(x), 0) / r.length;
  return r.length ? { n: r.length, general: avg((x) => x.general), load: avg((x) => x.load) } : null;
}
/** Does this review speak of this person: two words of the name, or one long one (with ב, ל, ש… attached). */
export function mentions(body: string, name: string): boolean {
  const words = nameWords(name), there = nameWords(body);
  const has = words.filter((w) => there.some((x) => x === w || (x.length <= w.length + 2 && x.endsWith(w) && /^[בלשוהמכ]{1,2}$/.test(x.slice(0, x.length - w.length)))));
  return has.length >= 2 || has.some((w) => w.length >= 5);
}
