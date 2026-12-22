/** Choosing a course's color. One choice for the whole app: calendar, timetable, course pages, flashcards and notebook. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type ClassSlot, type Course } from "../db/db";
import { COLORS_KEY, courseName, isHidden, setCourseColor, useCoursePrefs } from "../courses/prefs";
import { currentCourses } from "../courses/arrange";
import { codeIn } from "../calendar/look";
import { colorKey, EXTRA_TONES, keyOfCode, toneOf, TONES, toneVars, type CourseColors, type Tone } from "./ui/palette";
import { AppIcon } from "./ui/AppIcons";
import { Modal } from "./Modal";

/** `also`: another key the color may sit under (the course's timetable code), so "automatic" clears both. */
export interface ColorTarget { key: string; name: string; also?: string }
export const colorTarget = (c: Course): ColorTarget => ({ key: colorKey(c), name: courseName(c), also: c.courseCode });
export const codeTarget = (code: string, name: string): ColorTarget => ({ key: keyOfCode(code), name, also: code });

const NONE: CourseColors = {};
const Dot = ({ tone, className = "" }: { tone: Tone; className?: string }) => <span aria-hidden className={`inline-block shrink-0 rounded-full ${className}`} style={{ ...toneVars(tone), background: "var(--course-accent)" }} />;

/** `tone`: the color shown now, where a list hands out its own automatic colors (the timetable). */
export function ColorSwatches({ target, tone }: { target: ColorTarget; tone?: Tone }) {
  const { t } = useTranslation();
  const colors = useLiveQuery(() => getKV<CourseColors>(COLORS_KEY, NONE), []) ?? NONE;
  const now = colors[target.key] ?? (target.also ? colors[target.also] : undefined), shown = now ?? tone ?? toneOf(target.key);
  const custom = shown.startsWith("#") ? shown : "";
  // The system color picker reports every movement: save when it rests.
  const [draft, setDraft] = useState(""), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = async (tone: Tone | null) => { setDraft(""); if (target.also && target.also !== target.key) await setCourseColor(target.also, null); await setCourseColor(target.key, tone); };
  const ring = "ring-2 ring-slate-800 ring-offset-2 ring-offset-white";
  return (
    <div>
      <div role="radiogroup" aria-label={t("color.of", { name: target.name })} className="flex flex-wrap gap-1">
        {[...TONES, ...EXTRA_TONES].map((x) => (
          <button key={x} type="button" role="radio" aria-checked={shown === x} data-tone={x} title={t(`color.names.${x}`)} aria-label={t(`color.names.${x}`)} onClick={() => void pick(x)}
            className="flex h-11 w-11 items-center justify-center rounded-full"><Dot tone={x} className={`h-8 w-8 transition hover:scale-110 ${shown === x ? ring : ""}`} /></button>
        ))}
        <label title={t("color.custom")} className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full">
          <span aria-hidden className={`flex h-8 w-8 items-center justify-center rounded-full ${custom || draft ? ring : ""}`} style={{ background: draft || custom || "conic-gradient(#f43f5e, #f59e0b, #84cc16, #14b8a6, #3b82f6, #8b5cf6, #f43f5e)" }}>
            {!custom && !draft && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs text-slate-700"><AppIcon n="plus" /></span>}</span>
          <input type="color" aria-label={t("color.custom")} value={draft || custom || "#3b82f6"} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(e) => { const v = e.target.value.toLowerCase() as Tone; setDraft(v); clearTimeout(timer.current); timer.current = window.setTimeout(() => void pick(v), 250); }} />
        </label>
      </div>
      {now && <button type="button" data-color-auto onClick={() => void pick(null)} className="mt-1 min-h-9 text-xs font-medium text-brand-700 hover:underline"><AppIcon n="undo" /> {t("color.auto")}</button>}
    </div>
  );
}

export function ColorDialog({ target, tone, onClose }: { target: ColorTarget; tone?: Tone; onClose: () => void }) {
  const { t } = useTranslation();
  return <Modal title={t("color.title")} onClose={onClose}>
    <p className="break-words text-sm font-medium text-slate-800">{target.name}</p>
    <ColorSwatches target={target} tone={tone} />
    <p className="text-xs text-slate-500">{t("color.everywhere")}</p>
  </Modal>;
}

/** A small button in the course's own color that opens the choice. */
export function ColorButton({ target, tone, className = "" }: { target: ColorTarget; tone?: Tone; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" data-color-button onClick={() => setOpen(true)} title={t("color.title")} aria-label={t("color.of", { name: target.name })}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 ${className}`}><Dot tone={tone ?? toneOf(target.key)} className="h-4 w-4 ring-1 ring-slate-300" /></button>
    {open && <ColorDialog target={target} tone={tone} onClose={() => setOpen(false)} />}
  </>;
}

/** Calendar: everything that has a color of its own there, one under the other. */
export default function CalendarColors({ courses, classes, onClose }: { courses: Course[]; classes: ClassSlot[]; onClose: () => void }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const [open, setOpen] = useState("");
  const planner = useLiveQuery(() => db.plannerItems.toArray(), []) ?? [];
  const list = new Map<string, ColorTarget>();
  const used = new Set([...classes, ...planner.filter((p) => !p.deleted)].map((x) => x.courseId));
  for (const c of [...new Set([...currentCourses(courses), ...courses.filter((c) => used.has(c.id))])]) if (!isHidden(c.id, prefs)) list.set(colorKey(c), colorTarget(c));
  const known = new Set(courses.map((c) => c.id));
  for (const c of classes) {
    if (c.courseId && known.has(c.courseId)) continue;
    const code = codeIn(c.id), x = code ? codeTarget(code, c.title.replace(/ · [^·]+$/, "")) : { key: c.title, name: c.title };
    if (!list.has(x.key)) list.set(x.key, x);
  }
  return <Modal title={t("color.all")} onClose={onClose}>
    <p className="text-sm text-slate-600">{t("color.everywhere")}</p>
    {!list.size && <p className="text-sm text-slate-500">{t("color.none")}</p>}
    <ul className="divide-y divide-slate-100">
      {[...list.values()].map((x) => (
        <li key={x.key}>
          <button type="button" data-color-row aria-expanded={open === x.key} onClick={() => setOpen(open === x.key ? "" : x.key)} className="flex min-h-11 w-full items-center gap-3 py-2 text-start text-sm">
            <Dot tone={toneOf(x.key)} className="h-5 w-5" /><span className="min-w-0 flex-1 break-words text-slate-800">{x.name}</span>
            <AppIcon n="chevron" className={`text-slate-400 transition-transform ${open === x.key ? "rotate-180" : ""}`} />
          </button>
          {open === x.key && <div className="pb-3"><ColorSwatches target={x} /></div>}
        </li>
      ))}
    </ul>
  </Modal>;
}
