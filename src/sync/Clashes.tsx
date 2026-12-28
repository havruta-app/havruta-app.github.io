/** Everything that was changed on two devices at once and waits for a decision: notes, and the rules of a course's grade. */
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui";
import { courseName } from "../courses/prefs";
import { db, setKV } from "../db/db";
import { bookHref } from "../notes/tree";
import type { RulesClash } from "./merge";
import { copies } from "./noteConflict";

const RULES = "private.syncClash.";
export const countClashes = async () => (await copies()).length + (await db.kv.where("key").startsWith(RULES).count());
export default function Clashes({ onGo }: { onGo?: () => void }) {
  const { t } = useTranslation();
  const d = useLiveQuery(async () => {
    const rules = await db.kv.where("key").startsWith(RULES).toArray();
    return { notes: await copies(), rules: await Promise.all(rules.map(async (r) => { const c = r.value as RulesClash; return { ...c, row: r.key, course: await db.courses.get(c.key.split(".").slice(2).join(".")) }; })) };
  }, []);
  if (!d || !(d.notes.length + d.rules.length)) return null;
  return (
    <ul data-clashes className="rows">
      {d.notes.map((n) => <li key={n.id} className="space-y-2 py-2 text-sm"><p className="break-words"><bdi>{n.title}</bdi></p><a className="act" href={bookHref(n.notebookId ?? n.courseId, n.id)} onClick={onGo}>{t("devices.clash.compare")}</a></li>)}
      {d.rules.map((r) => (
        <li key={r.row} data-rules-clash className="space-y-2 py-2 text-sm">
          <p className="break-words">{t("devices.rules.body", { course: r.course ? courseName(r.course) : t("devices.rules.course") })}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" className="text-xs" onClick={() => void db.kv.delete(r.row)}>{t("devices.rules.stay")}</Button>
            <Button variant="subtle" className="text-xs" onClick={() => void (async () => { await setKV(r.key, r.value); await db.kv.delete(r.row); })()}>{t("devices.rules.take", { name: r.deviceName })}</Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
