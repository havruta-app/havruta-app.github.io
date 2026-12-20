/**
 * Which course an email belongs to: by the sender (a course staff address), the course number in the
 * subject or text (Technion-style codes match in 8- and 6-digit forms), or the course name in the subject.
 */
export interface CourseSig { id: string; name: string; alias?: string; code?: string; shortname?: string; staff: string[] }
export interface MailLike { subject: string; preview: string; from: { address: string; name?: string }; orig?: { from?: { address: string; name?: string }; subject?: string } }

const norm = (s: string) => s.toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/["'״׳`()[\]{}.,:;!?\-–—_/\\|]+/g, " ").replace(/\s+/g, " ").trim();

/** "02340218" also appears as "234218" and "0234-0218"; other codes as written. */
export function codeForms(code: string): string[] {
  const d = code.replace(/\D/g, "");
  if (d.length < 5) return [];
  const out = new Set([d]);
  if (d.length === 8 && d[0] === "0" && d[4] === "0") out.add(d.slice(1, 4) + d.slice(5));
  if (d.length === 6) out.add(`0${d.slice(0, 3)}0${d.slice(3)}`);
  return [...out];
}

/** Code from the course record: the saved code, else the leading digits of the short name. */
export function courseCodeOf(c: { courseCode?: string; shortname?: string }): string {
  return c.courseCode || c.shortname?.match(/\d{5,}/)?.[0] || "";
}

function score(m: MailLike, c: CourseSig): number {
  let s = 0;
  const from = m.from.address.toLowerCase();
  if (from && c.staff.some((x) => x.toLowerCase() === from)) s += 3;
  const digits = ` ${`${m.subject} ${m.preview}`.replace(/(\d)[\s-](?=\d)/g, "$1")} `;
  if (codeForms(c.code ?? "").some((f) => new RegExp(`(^|\\D)${f}(\\D|$)`).test(digits))) s += 3;
  const subj = ` ${norm(m.subject)} `;
  for (const n of [c.alias, c.name]) {
    const k = norm(n ?? "");
    if (k.length >= 4 && subj.includes(` ${k} `)) { s += 2; break; }
  }
  return s;
}

/** The best-matching course, or null when nothing is a clear match. */
export function courseOf(m: MailLike, courses: CourseSig[]): string | null {
  let best: string | null = null, top = 0, tie = false;
  // A forwarded email is judged by its original sender and subject too.
  const fwd = m.orig ? { ...m, from: m.orig.from ?? m.from, subject: m.orig.subject ?? m.subject } : null;
  for (const c of courses) {
    const s = Math.max(score(m, c), fwd ? score(fwd, c) : 0);
    if (s > top) { top = s; best = c.id; tie = false; } else if (s && s === top) tie = true;
  }
  return top >= 2 && !tie ? best : null;
}
