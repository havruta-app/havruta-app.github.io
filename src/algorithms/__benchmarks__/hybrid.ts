/**
 * The rules with the tiny net as a second opinion, as they would work together in the app. The net speaks only when it is
 * sure of itself and the rules are not: dates always come from the rules. It stays here, out of the app, for every task in
 * which gate.test.ts finds that it does not help.
 */
import { datesIn, kindIn, sentences, timeIn, understand, type Intent, type MsgEvent } from "../messageIntent";
import type { Answer, Task } from "../tinyNet";
import { rankCourses, type CourseSig, type MailLike } from "../../mail/match";
import { findRecordings } from "../../moodle/recordings";
export type Ask = (task: Task, text: string) => Answer | null;

const OLD = /(?:מ-?|במקום |ולא |from |instead of |planned |שתוכנן |המתוכנן )\s*(?:ה-?|ב-?|on |the )?$/i;
export function messagesWith(ask: Ask) {
  return (text: string, subject: string, ref: Date): MsgEvent[] => {
    const rules = understand(text, subject, ref), out = [...rules];
    for (const s of sentences(`${text}\n${subject}`)) {
      const a = ask("intent", s); if (!a?.sure || /\?/.test(s)) continue;
      const mine = rules.filter((e) => e.quote.startsWith(s.slice(0, 200)));
      if (mine.length > 1 || (mine[0] && (mine[0].intent !== "new" || a.label === "new"))) continue; // the rules found a definite meaning
      const all = datesIn(s, ref), fresh = all.filter((f) => !OLD.test(s.slice(0, f.at))), date = fresh.at(-1)?.date, old = all.find((f) => !fresh.includes(f))?.date;
      if (mine[0]) out.splice(out.indexOf(mine[0]), 1);
      if (a.label === "none" || (a.label !== "grades" && !date)) { if (mine[0] && a.label !== "none") out.push(mine[0]); continue; }
      out.push({ intent: a.label as Intent, kind: kindIn(s), date: a.label === "grades" ? undefined : date, oldDate: a.label === "move" ? old : undefined, time: a.label === "grades" ? null : timeIn(s), confidence: 0.7 * a.p, quote: s });
    }
    return out;
  };
}
/** The net can say "this is not about a course at all", or tip a course that nearly led. */
export const mailWith = (ask: Ask) => (m: MailLike, courses: CourseSig[]): string | null => {
  const [a, b] = rankCourses(m, courses), n = ask("mail", m.subject);
  const rules = a && a.score >= 1.7 && a.score - (b?.score ?? 0) >= 0.75 ? a.id : null;
  if (!n?.sure || !a || a.score >= 3) return rules;
  return n.label === "other" ? null : rules ?? (a.score >= 1.1 && a.score - (b?.score ?? 0) >= 0.4 ? a.id : null);
};
export const recordingsWith = (ask: Ask): typeof findRecordings => (sections) => {
  const rules = findRecordings(sections), has = new Map(rules.map((r) => [r.id, r]));
  return sections.flatMap((s) => s.modules.flatMap((m) => {
    const r = has.get(`m${m.id}`), a = ask("recording", m.name), unsure = !r?.host && !r?.panopto && ["url", "page", "lti"].includes(m.modname);
    if (!unsure || !a?.sure) return r ? [r] : [];
    return a.label === "yes" ? [r ?? { id: `m${m.id}`, name: m.name, href: m.url ?? "", section: s.name, direct: false, panopto: false }] : [];
  }));
};
