/** Havruta as an app on this device: installing it, and the number on its icon. */
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useReducer } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { getKV, setKV } from "../db/db";
import { badgeSupported, updateBadge } from "../pwa/badge";
import { canPromptInstall, isIOS, isStandalone, onInstallChange, promptInstall } from "../pwa/install";

export function AppSettings() {
  const { t } = useTranslation(), [, again] = useReducer((n: number) => n + 1, 0), badge = useLiveQuery(() => getKV<boolean>("settings.appBadge", true), [], true);
  useEffect(() => onInstallChange(again), []);
  return <>
    <div className="space-y-3 text-sm text-slate-700">
      {isStandalone() ? <p><AppIcon n="checkCircle" /> {t("settings.app.installed")}</p>
        : isIOS() ? <ol className="list-decimal space-y-1 ps-5"><li>{t("pwa.iosStep1")}</li><li>{t("pwa.iosStep2")}</li><li>{t("pwa.iosStep3")}</li></ol>
          : canPromptInstall() ? <><p>{t("pwa.body")}</p><Button onClick={() => void promptInstall().then(again)}>{t("pwa.install")}</Button></> : <p>{t("settings.app.byMenu")}</p>}
    </div>
    {badgeSupported() && <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={badge} onChange={async (e) => { await setKV("settings.appBadge", e.target.checked); void updateBadge(); }} />{t("remind.badge")}</label>}
  </>;
}
