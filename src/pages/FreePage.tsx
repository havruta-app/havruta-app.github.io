import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { classInWeek, db } from "../db/db";
import FreeWindows from "../schedule/FreeWindows";
import { toMin, type Busy } from "../schedule/freeWindows";

/** #/free: my week (calendar classes in their teaching weeks) against friends' free-time links. */
export default function FreePage() {
  const { t } = useTranslation();
  const mine = useLiveQuery(async () => {
    const now = new Date(), all = await db.classes.filter((c) => !c.deleted).toArray();
    // This week's classes; between semesters, the ones that haven't started yet.
    const current = all.filter((c) => classInWeek(c, now));
    const cs = current.length ? current : all.filter((c) => !c.until || new Date(`${c.until}T23:59`) >= now);
    return cs.map((c): Busy => ({ day: c.day, start: toMin(c.start), end: toMin(c.end) }));
  }, [], [] as Busy[]);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">🤝 {t("free.title")}</h1>
      <FreeWindows mine={mine} />
    </div>
  );
}
