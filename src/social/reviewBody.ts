/** What a course review may contain, apart from signing it (reviews.ts), so the demo can use it without the signing library. */
export interface ReviewBody { hours: number; fair: number; material: number; rec: boolean; tip?: string; sem?: string }
export const reviewsKey = (courseKey: string) => `reviews.${courseKey}`;

const line = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
/** null unless every number is there and in range. */
export function cleanReview(raw: unknown): ReviewBody | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isInteger(v) && v >= a && v <= b;
  if (!num(o.hours, 0, 40) || !num(o.fair, 1, 5) || !num(o.material, 1, 5) || typeof o.rec !== "boolean") return null;
  const tip = line(o.tip, 280), sem = line(o.sem, 12);
  return { hours: o.hours as number, fair: o.fair as number, material: o.material as number, rec: o.rec, ...(tip ? { tip } : {}), ...(/^\d{4}-?[ABS]$/i.test(sem) ? { sem: sem.replace("-", "").toUpperCase() } : {}) };
}
