/** How well a deck is remembered today, and how the review schedule is set: default, or fitted to this student. */
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Flashcard } from "../db/db";
import { chance } from "../flashcards/fsrs";
import { ENOUGH } from "../flashcards/fit";
import { getPrefs, savePrefs, settingsOf } from "../flashcards/store";
import { Select } from "./ui";
import { toast } from "./fx";

export default function CardMemory({ cards }: { cards: Flashcard[] }) {
  const { t, i18n } = useTranslation();
  const data = useLiveQuery(async () => ({ prefs: await getPrefs(), n: await db.reviewLogs.count() }), []);
  if (!data) return null;
  const { prefs, n } = data, o = settingsOf(prefs), mine = !!prefs.w && !prefs.off;
  const known = cards.map((c) => chance(c, Date.now(), o.w)).filter((x): x is number => x !== null);
  const pct = (x: number) => new Intl.NumberFormat(i18n.language === "he" ? "he-IL" : "en", { style: "percent" }).format(x);
  const avg = known.reduce((a, x) => a + x, 0) / (known.length || 1);
  return (
    <details data-card-memory className="rounded-xl bg-slate-50 px-3 py-1 text-sm ring-1 ring-slate-200">
      <summary className="flex min-h-10 cursor-pointer flex-wrap items-center gap-x-2">
        <span className="font-medium text-slate-800">{known.length ? t("cardMemory.now", { p: pct(avg) }) : t("cardMemory.new")}</span>
        <span className="text-xs text-slate-500">{t(mine ? "cardMemory.mine" : "cardMemory.default")}</span>
      </summary>
      <div className="space-y-3 pb-3 pt-1 text-slate-600">
        <p>{mine ? t("cardMemory.mineHow", { count: prefs.seen ?? n }) : n < ENOUGH ? t("cardMemory.wait", { count: ENOUGH - n }) : t("cardMemory.keep")}</p>
        <label className="flex flex-wrap items-center gap-2">{t("cardMemory.goal")}
          <Select value={String(o.retention)} className="!w-auto" onChange={(e) => void savePrefs({ retention: Number(e.target.value) })}>
            {[0.8, 0.85, 0.9, 0.95].map((r) => <option key={r} value={r}>{pct(r)}{r === 0.9 ? ` (${t("cardMemory.usual")})` : ""}</option>)}
          </Select></label>
        <p className="text-xs text-slate-500">{t("cardMemory.goalHow")}</p>
        {(mine || prefs.off) && <button type="button" className="act" onClick={() => void savePrefs(prefs.off ? { off: false, seen: 0 } : { w: undefined, off: true }).then(() => toast(t(prefs.off ? "cardMemory.on" : "cardMemory.reset")))}>{t(prefs.off ? "cardMemory.turnOn" : "cardMemory.doReset")}</button>}
        <p className="text-xs text-slate-500">{t("cardMemory.private")}</p>
      </div>
    </details>
  );
}
