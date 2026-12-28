/** On a note that was written on two devices at once: says so quietly, and opens the comparison (by itself, for whoever asked for that in Settings). */
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button } from "../components/ui";
import { db } from "../db/db";
import { getMeta } from "./device";
import { copies, keepBoth, pairOf, type Pair } from "./noteConflict";

const NoteConflictModal = lazy(() => import("./NoteConflictModal"));
export type ClashPref = "keep_both_banner" | "auto_open_compare";
export const CLASH_PREF = "conflictPref";

export default function ConflictBar({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  const { t } = useTranslation(), [shown, setShown] = useState<Pair | null>(null), opened = useRef("");
  const d = useLiveQuery(async () => {
    const n = await db.notes.get(id); if (!n || (!n.conflictOf && !(await copies()).some((c) => c.conflictOf === id))) return null;
    return { pair: await pairOf(id, await getMeta("deviceId", "")), copy: n.conflictOf ? n : null, auto: (await getMeta<ClashPref>(CLASH_PREF, "keep_both_banner")) === "auto_open_compare" };
  }, [id]);
  useEffect(() => { if (d?.auto && d.pair && opened.current !== d.pair.copy.id) { opened.current = d.pair.copy.id; setShown(d.pair); } }, [d]);
  if (!d || (!d.pair && !d.copy)) return null;
  const { pair } = d;
  return (
    <div data-conflict-bar>
      <Alert tone="warn">
        <p>{!pair ? t("devices.clash.alone") : d.copy ? t("devices.clash.barCopy", { name: d.copy.conflictDeviceName ?? "" }) : t("devices.clash.bar", { name: (pair.here === "copy" ? pair.copy.conflictKeptName : pair.copy.conflictDeviceName) ?? "" })}</p>
        <p className="mt-2 flex flex-wrap gap-2">
          {pair ? <Button variant="subtle" className="text-xs" onClick={() => setShown(pair)}>{t("devices.clash.compare")}</Button> : <Button variant="subtle" className="text-xs" onClick={() => void keepBoth(id)}>{t("devices.clash.keepAlone")}</Button>}
          {pair && <Button variant="ghost" className="text-xs" onClick={() => onOpen(d.copy ? pair.note.id : pair.copy.id)}>{t("devices.clash.openOther")}</Button>}
        </p>
      </Alert>
      {shown && <Suspense fallback={null}><NoteConflictModal pair={shown} onClose={() => setShown(null)} onOpen={(to) => { if (to !== id && (d.copy?.id === id || to === shown.note.id)) onOpen(to); }} /></Suspense>}
    </div>
  );
}
