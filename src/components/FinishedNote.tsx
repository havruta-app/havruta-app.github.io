/** Under the calendar: Moodle deadlines of courses from earlier years, which are left out, with a way to bring a course back. */
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { KEEP_OLD, dueBetween } from "../reminders";
import { AppIcon } from "./ui/AppIcons";

export default function FinishedNote({ sees }: { sees: (courseId?: string) => boolean }) {
  const { t, i18n } = useTranslation();
  const got = useLiveQuery(async () => {
    const now = Math.floor(Date.now() / 1000);
    return { items: await dueBetween(now - 7 * 86400, now + 180 * 86400, false, { old: true }), keep: await getKV<string[]>(KEEP_OLD, []) };
  }, []);
  const items = (got?.items ?? []).filter((x) => sees(x.courseId)), keep = got?.keep ?? [];
  if (!items.length) return null;
  const courses = [...new Map(items.map((x) => [x.courseId, x.courseName])).entries()];
  const out = items.filter((x) => !keep.includes(x.courseId)).length;
  const flip = (id: string) => void setKV(KEEP_OLD, keep.includes(id) ? keep.filter((x) => x !== id) : [...keep, id]);
  const day = (sec: number) => new Date(sec * 1000).toLocaleDateString(i18n.language, { day: "numeric", month: "numeric", year: "2-digit" });
  return (
    <details data-finished className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
      <summary className="cursor-pointer text-slate-600">{out ? t("finished.hidden", { count: out }) : t("finished.allShown")}</summary>
      <p className="mt-2 text-xs text-slate-500">{t("finished.why")}</p>
      <ul className="mt-2 divide-y divide-slate-100">{courses.map(([id, name]) => (
        <li key={id} className="flex flex-wrap items-center gap-2 py-2">
          <span className="min-w-0 flex-1 basis-48"><span className="block break-words font-medium text-slate-800">{name}</span>
            <span className="block break-words text-xs text-slate-500">{items.filter((x) => x.courseId === id).slice(0, 4).map((x) => `${x.name} (${day(x.due)})`).join(" · ")}</span></span>
          <button type="button" onClick={() => flip(id)} className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50"><AppIcon n={keep.includes(id) ? "eyeOff" : "eye"} /> {t(keep.includes(id) ? "finished.hide" : "finished.show")}</button>
        </li>))}</ul>
    </details>
  );
}
