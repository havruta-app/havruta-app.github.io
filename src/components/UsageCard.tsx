import { useState } from "react";
import { useTranslation } from "react-i18next";
import { setUsageOn, usageOn } from "../usage";
import { Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Settings: the anonymous feature counts, what they contain, and a switch to turn them off. */
export function UsageCard() {
  const { t } = useTranslation();
  const [on, setOn] = useState(usageOn());
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold"><AppIcon n="chart" /> {t("usage.title")}</h2>
      <p className="text-sm text-slate-600">{t("usage.intro")}</p>
      <ul className="grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
        <li><AppIcon n="checkCircle" /> {t("usage.has")}</li>
        <li><AppIcon n="ban" /> {t("usage.hasNot")}</li>
      </ul>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={on} onChange={(e) => { setUsageOn(e.target.checked); setOn(e.target.checked); }} />
        <span>{t("usage.toggle")}</span>
      </label>
    </Card>
  );
}
