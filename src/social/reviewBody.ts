/** What a course review may contain, apart from signing it (reviews.ts), so the demo can use it without the signing library. */
export interface ReviewBody { hours: number; fair: number; material: number; rec: boolean; tip?: string; sem?: string;
  /** The range of their final grade (an index in BUCKETS), only if the student chose to add it. Never filled in from Grades. */ grade?: number }
export const reviewsKey = (courseKey: string) => `reviews.${courseKey}`;

const line = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
/** null unless every number is there and in range. */
export function cleanReview(raw: unknown): ReviewBody | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isInteger(v) && v >= a && v <= b;
  if (!num(o.hours, 0, 40) || !num(o.fair, 1, 5) || !num(o.material, 1, 5) || typeof o.rec !== "boolean") return null;
  const tip = line(o.tip, 280), sem = line(o.sem, 12);
  const grade = num(o.grade, 0, 9) ? o.grade as number : undefined;
  return { hours: o.hours as number, fair: o.fair as number, material: o.material as number, rec: o.rec, ...(tip ? { tip } : {}), ...(grade !== undefined ? { grade } : {}), ...(/^\d{4}-?[ABS]$/i.test(sem) ? { sem: sem.replace("-", "").toUpperCase() } : {}) };
}
/** Fewer answers than this are not shown as a chart: a few people could be recognised, and it says little. */
export const MIN_GRADES = 5;
/** How many chose each range, or null while there are too few. One per student: a review replaces the one before it. */
export function gradeCounts(list: { grade?: number }[]): number[] | null {
  const with_ = list.filter((r) => r.grade !== undefined);
  if (with_.length < MIN_GRADES) return null;
  const out = Array<number>(10).fill(0);
  for (const r of with_) out[r.grade!]++;
  return out;
}
