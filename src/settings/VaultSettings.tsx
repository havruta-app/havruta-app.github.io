/** The code of the vault, and the key for the day it is forgotten. */
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { RecoveryKeyCard } from "../components/RecoveryKey";
import { Button, Card } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { getKV } from "../db/db";
import { isDemo } from "../demo/mode";

const NewCode = lazy(() => import("../sync/MyDevices").then((m) => ({ default: m.NewCode })));

export function VaultSettings() {
  const { t } = useTranslation(), [code, setCode] = useState(false), active = useLiveQuery(() => getKV<string | null>("cloud.active", null), [], null);
  return <>
    {!!active && active !== "folder" && !isDemo() && <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="lock" /> {t("settings.code")}</h2>
      {code ? <Suspense fallback={null}><NewCode dropOld={false} onDone={() => setCode(false)} /></Suspense> : <><p className="text-sm text-slate-600">{t("settings.codeHint")}</p><Button variant="subtle" onClick={() => setCode(true)}><AppIcon n="key" /> {t("devices.code.change")}</Button></>}
    </Card>}
    <RecoveryKeyCard />
  </>;
}
