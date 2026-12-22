import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppIcon } from "./ui/AppIcons";

const APPS = ["samsung", "apple", "notability"] as const;
type App = (typeof APPS)[number];
const ICON: Record<App, string> = { samsung: "sticky", apple: "book", notability: "write" };

/** Step-by-step guides, both directions (into Havruta and out to the app), per notes app. */
export function NotesGuides({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const [app, setApp] = useState<App>("samsung");
  const steps = (k: string) => t(k).split(" | ");
  return (
    <div className={compact ? "" : "rounded-2xl bg-slate-50 p-3"}>
      <div role="tablist" aria-label={t("notesApps.guides")} className="mb-2 flex flex-wrap gap-1">
        {APPS.map((a) => (
          <button key={a} role="tab" type="button" aria-selected={app === a} onClick={() => setApp(a)}
            className={`rounded-full px-3 py-1 text-xs ${app === a ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"}`}>
            <AppIcon n={ICON[a]} /> {t(`notesApps.app.${a}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        {(["in", "out"] as const).map((d) => (
          <div key={d} className="min-w-0 rounded-xl bg-white p-3 ring-1 ring-slate-200">
            <h4 className="mb-1.5 text-xs font-semibold text-slate-600">{t(`notesApps.dir.${d}`)}</h4>
            <ol className="list-decimal space-y-1 ps-5 text-[13px] leading-5 text-slate-700">
              {steps(`notesApps.guide.${app}.${d}`).map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}
