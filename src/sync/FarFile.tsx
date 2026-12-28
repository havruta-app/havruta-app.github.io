/** A file that is in the student's cloud and not on this device yet: it comes down when it is opened. */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cloudErrorKind } from "../cloud/errors";
import { Alert, Button } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { filesOf, kit, LOCK } from "./run";
import { withTabLock } from "./tabs";

const going = new Map<string, Promise<unknown>>(); // asked for twice at once (split view): brought once
const bring = (id: string) => { const now = going.get(id) ?? withTabLock(LOCK, async () => (await filesOf(await kit())).open(id), { wait: true }).finally(() => going.delete(id)); going.set(id, now); return now; };
/** `onSkip`: there is something else to open instead (the course's own file). */
export default function FarFile({ id, name, onSkip }: { id: string; name?: string; onSkip?: { label: string; run: () => void } }) {
  const { t } = useTranslation(), [err, setErr] = useState("");
  const get = useCallback(() => { setErr(""); let up = true; bring(id).catch((e) => { if (!up) return; const k = navigator.onLine ? cloudErrorKind(e) : "offline"; setErr((e as Error)?.message === "NO_CLOUD" ? t("devices.far.noCloud") : k === "unknown" ? t("devices.far.failed") : t(`cloud.err.${k}`)); }); return () => { up = false; }; }, [id, t]);
  useEffect(get, [get]);
  return (
    <div data-far-file className="mx-auto max-w-lg space-y-3 pt-6 text-center text-sm">
      {name && <p dir="auto" className="break-words font-medium">{name}</p>}
      {err ? <><Alert tone="warn">{err}</Alert><Button onClick={get}>{t("devices.far.again")}</Button></> : <p role="status" className="text-slate-600"><AppIcon n="cloud" /> {t("devices.far.coming")}</p>}
      {onSkip && <Button variant="ghost" onClick={onSkip.run}>{onSkip.label}</Button>}
    </div>
  );
}
