import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { WEATHER_KEY } from "../greeting/weather";
import { getDensity, getTheme, setDensity, setTheme, type Density, type ThemeChoice } from "../theme";

/** Theme and density pickers, as two small segmented controls. */
export function LookSettings() {
  const { t } = useTranslation();
  const [theme, setT] = useState<ThemeChoice>(getTheme);
  const [density, setD] = useState<Density>(getDensity);
  const weather = useLiveQuery(() => getKV<boolean>(WEATHER_KEY, true), []) ?? true;
  return (
    <div className="space-y-3">
      <Segmented label={t("look.theme")} value={theme}
        options={(["light", "dark", "system"] as const).map((v) => ({ v, label: t(`look.${v}`) }))}
        onChange={(v) => { setTheme(v); setT(v); }} />
      <Segmented label={t("look.density")} value={density}
        options={(["comfortable", "compact"] as const).map((v) => ({ v, label: t(`look.${v}`) }))}
        onChange={(v) => { setDensity(v); setD(v); }} />
      <div className="text-sm">
        <label className="flex min-h-9 items-center gap-2 font-medium text-slate-700"><input type="checkbox" className="h-4 w-4" checked={weather} onChange={(e) => void setKV(WEATHER_KEY, e.target.checked)} />{t("greet.weatherSetting")}</label>
        <p className="text-xs text-slate-500">{t("greet.weatherHint")} <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">{t("greet.weatherBy")}</a></p>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-1">
      <div className="text-sm font-medium text-slate-700">{label}</div>
      <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {options.map((o) => (
          <button key={o.v} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)}
            className={`min-h-9 rounded-lg px-3 text-sm transition ${value === o.v ? "bg-white font-semibold text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
