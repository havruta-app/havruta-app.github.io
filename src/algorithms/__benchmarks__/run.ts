import { understand, type MsgEvent } from "../messageIntent";
import { NOW, type MsgCase } from "./messages";

export interface Score { tp: number; fp: number; fn: number; exact: number; n: number; misses: string[] }
export const blank = (): Score => ({ tp: 0, fp: 0, fn: 0, exact: 0, n: 0, misses: [] });
export const f1 = (s: Score) => (s.tp ? (2 * s.tp) / (2 * s.tp + s.fp + s.fn) : 0);
export const line = (name: string, s: Score) => `${name.padEnd(28)} precision ${pc(s.tp / (s.tp + s.fp || 1))}  recall ${pc(s.tp / (s.tp + s.fn || 1))}  F1 ${pc(f1(s))}  fully right ${s.exact}/${s.n}`;
const pc = (x: number) => `${(x * 100).toFixed(1).padStart(5)}%`;

/** Compares two lists of labels. */
export function tally(s: Score, label: string, got: string[], want: string[]) {
  const left = [...want]; let tp = 0;
  for (const g of got) { const i = left.indexOf(g); if (i >= 0) { left.splice(i, 1); tp++; } }
  s.tp += tp; s.fp += got.length - tp; s.fn += left.length; s.n++;
  if (got.length === tp && !left.length) s.exact++; else s.misses.push(`${label}\n     got  ${got.join(" | ") || "–"}\n     want ${want.join(" | ") || "–"}`);
}
const dm = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}`;
const hhmm = (t?: { start: string } | null) => (t ? ` ${t.start.replace(/^0/, "")}` : "");
export const LETTER = { new: "N", move: "M", cancel: "C", extend: "E", grades: "G" } as const;
/** An event in the short form of the example set. */
export const label = (e: MsgEvent) => (e.intent === "grades" ? "G" : e.intent === "cancel" ? `C ${e.date ? dm(e.date) : "-"}` : e.intent === "extend" && !e.date ? `E +${e.addHours}h` : `${LETTER[e.intent]} ${e.intent === "move" ? `${e.oldDate ? dm(e.oldDate) : "?"}>` : ""}${e.date ? dm(e.date) : "?"}${hhmm(e.time)}`);
const today = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).getTime();
export function messages(cases: MsgCase[], read: (text: string, subject: string) => string[] = (t, s) => understand(t, s, NOW).filter((e) => !e.date || e.date.getTime() >= today).map(label)): Score {
  const s = blank();
  for (const [text, want, subject = ""] of cases) tally(s, text, read(text, subject), want);
  return s;
}

import { courseOf } from "../../mail/match";
import { COURSES, type MailCase } from "./mail";
/** A course that should not have been named is a false find; null when null was wanted counts only as fully right. */
export function mail(cases: MailCase[], of: typeof courseOf = courseOf): Score {
  const s = blank();
  for (const [subject, want, o = {}] of cases) {
    const got = of({ subject, preview: o.preview ?? "", from: { address: o.from ?? "someone@gmail.com", name: o.name } }, COURSES);
    tally(s, subject, got ? [got] : [], want ? [want] : []);
  }
  return s;
}

import { findRecordings, type ModuleLike } from "../../moodle/recordings";
import type { RecCase } from "./recordings";
/** Each section on its own, as the app reads it. */
export function recordings(cases: RecCase[], find: typeof findRecordings = findRecordings): Score {
  const s = blank(); let id = 0;
  for (const [section, items] of cases) {
    const modules = items.map(([name, type, where]): ModuleLike => { id++; return { id, name, modname: type === "file" ? "resource" : type, url: `https://moodle.uni.ac.il/mod/${type}/view.php?id=${id}`, files: where ? [type === "file" ? { fileurl: `https://moodle.uni.ac.il/pluginfile.php/${id}/${where}`, filename: where } : { fileurl: where }] : undefined }; });
    const got = new Set(find([{ name: section, modules }]).map((r) => r.id));
    items.forEach(([name, , , rec], i) => tally(s, `${section} / ${name}`, got.has(`m${modules[i].id}`) ? ["rec"] : [], rec ? ["rec"] : []));
  }
  return s;
}
