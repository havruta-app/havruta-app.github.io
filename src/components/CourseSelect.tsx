/**
 * Choosing a course, everywhere: this semester's courses of the chosen degree and personal ones, grouped by semester.
 * Everything else (earlier semesters, other degrees) appears after "more courses…".
 */
import { useState, type SelectHTMLAttributes } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../db/db";
import { arrange, currentCourses } from "../courses/arrange";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { useLens } from "../grades/degreeStore";
import { semLabel } from "../util/semester";
import { Select } from "./ui";

const MORE = "__more";
type Props = Pick<SelectHTMLAttributes<HTMLSelectElement>, "required" | "className" | "id"> & {
  value: string;
  onPick: (value: string, course?: Course) => void;
  /** The first option, for "no course". */
  none: string;
  idOf?: (c: Course) => string;
};

export function CourseSelect({ value, onPick, none, idOf = (c) => c.id, ...rest }: Props) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs(), lens = useLens();
  const all = (useLiveQuery(() => db.courses.toArray(), []) ?? []).filter((c) => !isHidden(c.id, prefs) || idOf(c) === value);
  const [more, setMore] = useState(false);
  const now = currentCourses(all.filter((c) => lens.sees(c.id)));
  // With nothing current (between years, an empty degree) the whole list is the only useful one.
  const list = more || !now.length ? all : all.filter((c) => now.includes(c) || idOf(c) === value);
  const groups = arrange(list, "semester", (c) => ({ semester: c.semester ?? "", institution: "", degree: "" }));
  const options = (cs: Course[]) => cs.map((c) => <option key={c.id} value={idOf(c)}>{courseName(c, prefs)}</option>);
  return (
    <Select {...rest} value={value} onChange={(e) => {
      const v = e.target.value;
      if (v === MORE) { setMore(true); return; } // the selection stays; the list is now complete
      onPick(v, all.find((c) => idOf(c) === v));
    }}>
      <option value="">{more && !value ? t("coursePick.nowAll") : none}</option>
      {groups.length === 1 ? options(groups[0].items) : groups.map((g) => <optgroup key={g.key} label={g.key ? semLabel(g.key, t) : t("degrees.noSemester")}>{options(g.items)}</optgroup>)}
      {list.length < all.length && <option value={MORE}>{t("coursePick.more", { count: all.length - list.length })}</option>}
    </Select>
  );
}
