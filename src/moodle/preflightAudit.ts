/** Checks a course before the semester opens: old dates, weights, solutions left visible, broken links and empty sections. Read-only. */
export type Severity = "critical" | "warning" | "info";
export type Check = "staleDate" | "weights" | "zeroWeight" | "solution" | "draft" | "badLink" | "emptyFolder" | "emptySection";
export interface Finding { check: Check; severity: Severity; name: string; section?: string; detail?: string; url?: string }
export interface AuditModule { id: number; name: string; modname: string; url?: string; hidden?: boolean; description?: string; files?: { filename: string; fileurl: string }[]; dates?: number[] }
export interface AuditSection { id: number | string; name: string; hidden?: boolean; summary?: string; modules: AuditModule[] }
export interface AuditItem { id: number; name: string; type: string; category?: number | null; weight?: number; hidden?: boolean; /** Someone already has a grade in it. */ graded?: boolean }
export interface AuditInput { site: string; courseId: number; now: number; /** Start of the course (unix seconds), when known. */ start?: number; sections: AuditSection[]; assignments: { name: string; cmid: number; duedate: number }[]; items: AuditItem[] }

const SOLUTION = /פתרו(?:ן|נות)|פיתרון|מחוון|\bsolutions?\b|\bsol\b|answer key|\brubric\b/i;
const DRAFT = /טיוט[הא]|\bdraft\b|\bwip\b|לא סופי/i;
/** Solutions of old exams are normal study material. */
const OLD_EXAM = /מבח(?:ן|ני)|בחינ(?:ה|ות)|בוחן|מועד|\bexams?\b|\bfinals?\b|\bmidterm\b|\bmoed\b|\bquiz\b|(?:19|20)\d\d|תש["״׳']?[א-ת]/i;
const WORK = /(?:תרגיל(?: בית)?|תרגול|מטלה|עבודה|ת["״]ב|פתרון|\b(?:hw|homework|ex|exercise|assignment|ps|problem set|sheet|lab|solution|sol)) ?#? ?(\d{1,2})(?!\d)/gi;
const words = (s: string) => s.replace(/[_\-.]+/g, " ").replace(/([a-z])(\d)/gi, "$1 $2").replace(/(\d)([a-z])/gi, "$1 $2").replace(/\b(pdf|docx?|zip)\b/gi, " ").replace(/\s+/g, " ");
const numbers = (s: string) => [...words(s).matchAll(WORK)].map((m) => Number(m[1]));
const DAY = 86_400;

/** Links inside a description that can't work for students. */
export function badLinks(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const raw = (m[1] ?? m[2] ?? "").trim().replace(/&amp;/g, "&");
    if (raw.startsWith("#") || /^(mailto|tel|data):/i.test(raw)) continue;
    if (isBad(raw)) out.push(raw.slice(0, 120) || "(empty)");
  }
  return [...new Set(out)];
}
export function isBad(raw: string): boolean {
  if (!raw || /^(file:|[a-z]:\\|\\\\)/i.test(raw)) return true;
  if (/^\/(?!\/)/.test(raw)) return false; // relative to the site
  try { const u = new URL(raw.startsWith("//") ? `https:${raw}` : raw); return !/^https?:$/.test(u.protocol) || /^(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.)/.test(u.hostname) || !u.hostname.includes("."); } catch { return true; }
}

export function audit(i: AuditInput): Finding[] {
  const out: Finding[] = [];
  const site = i.site.replace(/\/$/, "");
  const modUrl = (m: { id: number; modname: string }) => `${site}/mod/${m.modname}/view.php?id=${m.id}`;
  // Before the course start, or more than five months ago when the start is unknown or was itself copied from last year.
  const old = i.start && i.start > i.now - 300 * DAY ? i.start - 14 * DAY : i.now - 150 * DAY;
  const stale = (name: string, dates: number[], url: string, section?: string) => {
    const d = dates.filter((x) => x > 0 && x < old).sort((a, b) => b - a)[0];
    if (d && !dates.some((x) => x >= old)) out.push({ check: "staleDate", severity: "critical", name, section, url, detail: new Date(d * 1000).toISOString().slice(0, 10) });
  };
  const seen = new Set<number>();
  for (const a of i.assignments) { seen.add(a.cmid); stale(a.name, [a.duedate], `${site}/mod/assign/view.php?id=${a.cmid}`); }
  const open = i.assignments.filter((a) => a.duedate > i.now);
  for (const s of i.sections) {
    if (s.hidden) continue;
    const sUrl = `${site}/course/view.php?id=${i.courseId}`;
    const seenBad = badLinks(s.summary ?? "");
    for (const l of seenBad) out.push({ check: "badLink", severity: "warning", name: s.name, section: s.name, url: sUrl, detail: l });
    if (!s.modules.length && !(s.summary ?? "").replace(/<[^>]*>|&nbsp;|\s/g, "")) out.push({ check: "emptySection", severity: "info", name: s.name, url: sUrl });
    for (const m of s.modules) {
      if (m.hidden) continue;
      const url = m.modname === "label" ? sUrl : modUrl(m), at = { section: s.name, url };
      if (!seen.has(m.id) && (m.modname === "quiz" || m.modname === "assign") && m.dates?.length) stale(m.name, m.dates, url, s.name);
      for (const l of badLinks(m.description ?? "")) out.push({ check: "badLink", severity: "warning", name: m.name, ...at, detail: l });
      if (m.modname === "url") for (const f of m.files ?? []) if (isBad(f.fileurl)) out.push({ check: "badLink", severity: "critical", name: m.name, ...at, detail: f.fileurl.slice(0, 120) });
      if (m.modname === "folder" && !m.files?.length) out.push({ check: "emptyFolder", severity: "warning", name: m.name, ...at });
      if (!["resource", "folder", "page", "url", "book"].includes(m.modname)) continue;
      for (const n of [m.name, ...(m.modname === "folder" || m.modname === "resource" ? (m.files ?? []).map((f) => f.filename) : [])]) {
        if (SOLUTION.test(words(n))) {
          if (OLD_EXAM.test(words(n))) continue;
          // Paired by number ("Solution 3" with "Homework 3"); without a number it is only worth a look.
          const nums = numbers(n), pair = open.find((a) => (nums.length ? numbers(a.name).some((x) => nums.includes(x)) : true));
          if (pair) { out.push({ check: "solution", severity: nums.length ? "critical" : "warning", name: n, ...at, detail: pair.name }); break; }
        } else if (DRAFT.test(words(n))) { out.push({ check: "draft", severity: "warning", name: n, ...at }); break; }
      }
    }
  }
  const book = `${site}/grade/edit/tree/index.php?id=${i.courseId}`;
  const byCat = new Map<number, AuditItem[]>();
  for (const it of i.items) if (it.type !== "course" && it.type !== "category" && it.category) byCat.set(it.category, [...(byCat.get(it.category) ?? []), it]);
  const nested = i.items.some((x) => x.type === "category");
  for (const list of byCat.values()) {
    // Only where Moodle reports a weight for every item; a partial list can't be summed honestly.
    if (list.length < 2 || !list.every((x) => typeof x.weight === "number")) continue;
    const sum = Math.round(list.reduce((n, x) => n + x.weight!, 0) * 1000) / 10;
    if (!sum) continue; // nothing graded yet: Moodle reports zeros
    // Moodle doesn't say where a sub-category belongs, so a missing part may simply be that.
    if (sum > 100.5 || (sum < 99.5 && !nested)) out.push({ check: "weights", severity: "warning", name: list.map((x) => x.name).slice(0, 4).join(", "), url: book, detail: `${sum}%` });
    for (const x of list) if (x.weight === 0 && x.graded && !x.hidden) out.push({ check: "zeroWeight", severity: "info", name: x.name, url: book });
  }
  const rank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
