/** Courses in folds by semester. The current one is open and earlier ones closed, until the student chooses otherwise. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV, type Course } from "../db/db";
import { arrange, currentCourses, semKey } from "../courses/arrange";
import { semLabel } from "../util/semester";
import { AppIcon } from "./ui/AppIcons";

/** `place` keeps the choice apart per list. A single semester is shown without a fold. */
export function SemesterFolds({ place, courses, children }: { place: string; courses: Course[]; children: (list: Course[]) => ReactNode }) {
  const { t } = useTranslation();
  const chosen = useLiveQuery(() => getKV<Record<string, boolean>>("dash.semOpen", {}), []) ?? {};
  const groups = arrange(courses, "semester", (c) => ({ semester: semKey(c), institution: "", degree: "" }));
  if (groups.length < 2) return children(courses);
  const now = new Set(currentCourses(courses).map((c) => c.id));
  return groups.map((g) => {
    const id = `${place}|${g.key}`, open = chosen[id] ?? g.items.some((c) => now.has(c.id));
    return (
      <div key={g.key || "-"} data-course-sem={g.key || "none"} className="space-y-2">
        <button type="button" aria-expanded={open} onClick={() => void setKV("dash.semOpen", { ...chosen, [id]: !open })}
          className="flex min-h-9 w-full items-center gap-2 rounded-lg text-start text-sm font-medium text-slate-700 hover:text-brand-700">
          <span aria-hidden className={`inline-block text-slate-400 transition ${open ? "" : "ltr:-rotate-90 rtl:rotate-90"}`}><AppIcon n="chevron" /></span>
          {semLabel(g.key || "unknown", t)}
          <span className="rounded-full bg-slate-100 px-2 text-xs font-normal text-slate-500">{t("dash.courseCount", { count: g.items.length })}</span>
        </button>
        {open && children(g.items)}
      </div>
    );
  });
}
