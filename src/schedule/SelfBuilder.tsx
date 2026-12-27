/** Building the timetable by hand on the grid. */
import { useTranslation } from "react-i18next";
import { Button, Card } from "../components/ui";
import { buildCourse, lanes, measure, hhmm, type PlanCourse, type Prefs } from "./model";
import { AppIcon } from "../components/ui/AppIcons";
import { courseBlock, type Tone } from "../components/ui/palette";
import { DAYS, HOURS, bar, DayHead } from "./gridParts";

type Built = { c: PlanCourse; s: ReturnType<typeof buildCourse> }[];
/** Build it yourself: every part of every course on the grid; pick one of each kind, and what no longer fits goes away. */
export function SelfBuilder({ built, tones, prefs, onPick, onClear, actions }: {
  built: Built; tones: Map<string, Tone>; prefs: Prefs;
  onPick: (code: string, type: string, key: string | null) => void; onClear: () => void; actions?: React.ReactNode;
}) {
  const { t } = useTranslation();
  // once a lecture (or tutorial, lab…) is chosen, the other options of that type leave the grid; other types stay
  const items = built.flatMap(({ c, s }) => s.slots.filter((sl) => sl.chosen || s.pick[sl.type] === undefined).flatMap((sl) => sl.lessons.map((l) => ({ ...l, code: c.code, name: c.name, key: sl.key, chosen: sl.chosen }))));
  const chosen = items.filter((x) => x.chosen);
  const clashes = new Set(chosen.filter((a) => chosen.some((b) => b !== a && b.day === a.day && b.start < a.end && a.start < b.end)).map((x) => `${x.code}|${x.type}|${x.day}|${x.start}`));
  const showFri = items.some((l) => l.day === 5);
  const days = DAYS.filter((d) => d < 5 || showFri);
  const first = Math.max(6, Math.min(8, ...items.map((l) => Math.floor(l.start / 60))));
  const last = Math.min(22, Math.max(18, ...items.map((l) => Math.ceil(l.end / 60))));
  const hours = HOURS.filter((h) => h >= first && h < last);
  const doneN = built.filter((x) => x.s.done).length;
  const m = chosen.length ? measure(chosen, prefs) : null;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t("schedule.selfProgress", { done: doneN, n: built.length })}</span>
        {m && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t("schedule.daysOn", { n: m.days })}</span>}
        {m && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t("schedule.gaps", { h: (m.gaps / 60).toFixed(1).replace(/\.0$/, "") })}</span>}
        {clashes.size > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700"><AppIcon n="alert" /> {t("schedule.selfClash")}</span>}
        <div className="ms-auto flex flex-wrap gap-2">
          {actions}
          {chosen.length > 0 && <Button variant="subtle" onClick={onClear}><AppIcon n="eraser" /> {t("schedule.selfReset")}</Button>}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
        {built.map(({ c, s }) => (
          <span key={c.code} className={`rounded-full border px-2 py-0.5 ${s.done ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600"}`}
            style={bar(tones, c.code)}>
            {s.done ? <><AppIcon n="check" />{" "}</> : ""}{c.name}{!s.done && s.missing.length ? ` · ${t("schedule.selfMissing", { what: s.missing.join(", ") })}` : ""}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <div className="grid" style={{ minWidth: days.length * 72 + 46, gridTemplateColumns: `minmax(2.875rem, max-content) repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => <div key={d} className="pb-1 text-center text-xs font-semibold text-slate-600"><DayHead d={d} /></div>)}
          <div className="relative" style={{ height: hours.length * 48 }}>
            {hours.map((h, i) => <div key={h} data-hour className="absolute inset-x-0 whitespace-nowrap pe-1.5 text-end text-[11px] tabular-nums leading-none text-slate-500" style={{ top: i ? i * 48 - 5 : 0 }}><bdi dir="ltr">{hhmm(h * 60)}</bdi></div>)}
          </div>
          {days.map((d) => (
            <div key={d} className="relative border-s border-slate-100" style={{ height: hours.length * 48, backgroundImage: "repeating-linear-gradient(to bottom, transparent 0 47px, var(--color-slate-100) 47px 48px)" }}>
              {lanes(items.filter((l) => l.day === d)).map((l, i) => {
                const top = ((l.start - first * 60) / 60) * 48, h = Math.max(22, ((l.end - l.start) / 60) * 48 - 2);
                const clash = l.chosen && clashes.has(`${l.code}|${l.type}|${l.day}|${l.start}`);
                return (
                  <button key={i} type="button" aria-pressed={l.chosen} data-self={l.chosen ? "on" : "off"}
                    title={`${l.name} · ${l.type} · ${hhmm(l.start)}–${hhmm(l.end)}${l.where ? ` · ${l.where}` : ""}${l.who ? ` · ${l.who}` : ""}`}
                    onClick={() => onPick(l.code, l.type, l.chosen ? null : l.key)}
                    className={`absolute overflow-hidden rounded-md px-1 py-0.5 text-start text-[11px] leading-tight transition ${l.chosen ? "shadow-sm" : "hover:shadow-sm"} ${clash ? "ring-2 ring-red-500" : ""}`}
                    style={{ ...courseBlock(tones.get(l.code) ?? "slate"), top, height: h, insetInlineStart: `calc(${(l.lane / l.of) * 100}% + 1px)`, width: `calc(${100 / l.of}% - 2px)`,
                      ...(l.chosen ? {} : { background: "var(--surface, #fff)", outline: "1px dashed var(--course-border)", outlineOffset: -1 }) }}>
                    <div className="truncate font-semibold">{l.chosen ? <><AppIcon n="check" />{" "}</> : ""}{l.name}</div>
                    <div className="truncate">{l.type} · <span dir="ltr">{hhmm(l.start)}–{hhmm(l.end)}</span></div>
                    {l.who && h > 50 && <div className="truncate">{l.who}</div>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">{t("schedule.selfHint")}</p>
    </Card>
  );
}
