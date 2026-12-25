/**
 * Syllabus tracker: topics come from the course's Moodle sections (lectures, tutorials, files, pages,
 * videos) plus topics the student adds. Each has a status; readiness is a weighted share.
 */
export type TopicStatus = "none" | "started" | "reviewed" | "mastered";
export const STATUSES: TopicStatus[] = ["none", "started", "reviewed", "mastered"];
const WEIGHT: Record<TopicStatus, number> = { none: 0, started: 0.3, reviewed: 0.7, mastered: 1 };

export interface TopicState { status?: TopicStatus; minutes?: number; exam?: boolean; hidden?: boolean; /** When it was last marked (for joining two devices). */ at?: number }
export interface SyllabusState { items: Record<string, TopicState>; custom: { id: string; title: string; section?: string }[]; examDate?: number; examAt?: number; /** Own topics that were removed, and when. */ gone?: Record<string, number>; updatedAt?: number }
export interface Topic { key: string; title: string; section: string; custom?: boolean }

/** Modules that are study material (not activities like forums or submissions). */
const MATERIAL = new Set(["resource", "page", "url", "folder", "book", "lesson", "h5pactivity", "hvp", "kalvidres", "panopto", "lti", "label"]);

export function topicsFrom(sections: { id: string; name: string; modules: { id: number; name: string; modname: string }[] }[], s: SyllabusState): Topic[] {
  const out: Topic[] = [];
  for (const sec of sections) {
    for (const m of sec.modules) {
      if (!MATERIAL.has(m.modname) || !m.name.trim()) continue;
      out.push({ key: `m:${m.id}`, title: m.name.trim(), section: sec.name });
    }
  }
  for (const c of s.custom) out.push({ key: `c:${c.id}`, title: c.title, section: c.section ?? "", custom: true });
  return out;
}

export interface Readiness { pct: number; total: number; done: number; minutesLeft: number; notReviewed: Topic[]; daysLeft: number | null }

/**
 * Share of the way to "mastered" over visible topics (only exam topics when `examOnly`).
 * Minutes left counts the estimate of every topic not yet reviewed.
 */
export function readiness(topics: Topic[], s: SyllabusState, opts: { examOnly?: boolean; now?: number } = {}): Readiness {
  const vis = topics.filter((t) => !s.items[t.key]?.hidden && (!opts.examOnly || s.items[t.key]?.exam));
  let sum = 0, done = 0, minutesLeft = 0;
  const notReviewed: Topic[] = [];
  for (const t of vis) {
    const st = s.items[t.key] ?? {};
    const status = st.status ?? "none";
    sum += WEIGHT[status];
    if (status === "mastered") done++;
    if (status === "none" || status === "started") { notReviewed.push(t); minutesLeft += st.minutes ?? 0; }
  }
  const now = opts.now ?? Date.now();
  const daysLeft = s.examDate ? Math.ceil((s.examDate - now) / 86_400_000) : null;
  return { pct: vis.length ? Math.round((sum / vis.length) * 100) : 0, total: vis.length, done, minutesLeft, notReviewed, daysLeft };
}

export const nextStatus = (s: TopicStatus = "none"): TopicStatus => STATUSES[(STATUSES.indexOf(s) + 1) % STATUSES.length];
