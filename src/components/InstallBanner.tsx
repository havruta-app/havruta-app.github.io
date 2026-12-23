import { useEffect, useReducer } from "react";
import { grad } from "./ui/palette";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { canPromptInstall, isIOS, isStandalone, onInstallChange, promptInstall } from "../pwa/install";
import { isDemo } from "../demo/mode";
import { Button } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const SNOOZE_DAYS = 14;

/** Suggest installing Havruta: on iPhone this is what keeps Safari from deleting the data after 7 days. */
export function InstallBanner() {
  const { t } = useTranslation();
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => onInstallChange(rerender), []);
  const dismissedAt = useLiveQuery(() => getKV<number>("pwa.installDismissed", 0), []);
  if (dismissedAt === undefined || isStandalone() || isDemo()) return null; // a visitor in the demo came to look around
  if (Date.now() - dismissedAt < SNOOZE_DAYS * 86400_000) return null;
  const ios = isIOS();
  if (!ios && !canPromptInstall()) return null;
  const dismiss = () => setKV("pwa.installDismissed", Date.now());

  return (
    <div role="region" aria-label={t("pwa.title")} className="mx-auto -mb-2 max-w-6xl animate-fade-up px-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-100 p-4 shadow-sm" style={grad("left", "brand-50", "white")}>
        <IconBadge n="phone" tone="sky" size={56} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{t("pwa.title")}</div>
          {ios ? (
            <ol className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
              <li>1. {t("pwa.iosStep1")} <span aria-hidden className="inline-block rounded bg-white px-1 ring-1 ring-slate-200"><AppIcon n="upload" /></span></li>
              <li>2. {t("pwa.iosStep2")}</li>
              <li>3. {t("pwa.iosStep3")}</li>
            </ol>
          ) : <p className="text-sm text-slate-700">{t("pwa.body")}</p>}
          {ios && <p className="mt-1 text-xs text-slate-500">{t("pwa.iosWhy")}</p>}
        </div>
        {!ios && <Button onClick={async () => { if (await promptInstall()) await dismiss(); }}>{t("pwa.install")}</Button>}
        <button className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100" onClick={dismiss}>{t("pwa.later")}</button>
      </div>
    </div>
  );
}
