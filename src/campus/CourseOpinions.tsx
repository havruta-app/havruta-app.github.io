/** Grades of earlier semesters and opinions about a course, above the course's own ratings. On a computer only: it is a lot for a phone. */
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../db/db";
import { courseCodeOf } from "../mail/match";
import { useNarrow } from "../workspace/pane";
import CourseInsights from "./CourseInsights";
import { campusOf } from "./registry";

export default function CourseOpinions({ course }: { course: Course }) {
  const { t } = useTranslation();
  const phone = useNarrow(640), code = courseCodeOf(course);
  const campus = useLiveQuery(async () => { const a = await db.accounts.get(course.accountId); return campusOf(a?.institutionId, a?.siteUrl); }, [course.accountId]);
  if (phone || !campus || !code) return null;
  return (
    <section className="card rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="mb-3 text-base font-bold text-slate-900">{t("campus.about")}</h2>
      <CourseInsights institutionId={`il-${campus}`} code={code} own={false} />
    </section>
  );
}
