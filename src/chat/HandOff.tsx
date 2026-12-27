/** "Copy the material with a ready prompt": for students without an AI key, and for whoever prefers another chat. */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Textarea } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { buildHandOff, CHATS, copyLater, HAND_PRESETS, handSources, type HandOff as Ready, type HandPreset } from "./handoff";
import type { Source } from "./sources";

export default function HandOff({ sources, topic }: { sources: Source[]; topic: string }) {
  const { t, i18n } = useTranslation();
  const [done, setDone] = useState<(Ready & { preset: HandPreset; copied: boolean }) | null>(null);
  const [note, setNote] = useState("");
  const round = useRef(0);
  const run = async (preset: HandPreset) => {
    if (preset === "explain" && !topic.trim()) { setDone(null); setNote(t("chat.hand.needTopic")); return; }
    const mine = ++round.current;
    setNote("");
    const made = buildHandOff(sources, preset, topic, i18n.language);
    made.catch(() => {});
    try {
      const copied = await copyLater(made.then((r) => { if (!r) throw new Error("EMPTY"); return r.text; }));
      const r = await made;
      if (mine !== round.current) return;
      if (r) setDone({ ...r, preset, copied }); else { setDone(null); setNote(t("chat.hand.empty")); }
    } catch { if (mine === round.current) { setDone(null); setNote(t("chat.hand.failed")); } }
  };
  const names = handSources(sources).map((s) => s.label);
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm" data-hand-off>
      <h3 className="font-semibold text-slate-900"><AppIcon n="copy" /> {t("chat.hand.title")}</h3>
      <p className="text-slate-600">{t("chat.hand.body")}</p>
      <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(9.5rem,100%),1fr))" }}>
        {HAND_PRESETS.map(([p, icon]) => (
          <button key={p} type="button" onClick={() => void run(p)} aria-pressed={done?.preset === p}
            className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 text-start font-medium transition hover:border-brand-400 ${done?.preset === p ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-200 text-slate-800"}`}><AppIcon n={icon} /> {t(`chat.hand.${p}`)}</button>
        ))}
      </div>
      {names.length > 0 && <p className="truncate text-xs text-slate-500">{t("chat.hand.from", { list: names.join(", ") })}</p>}
      {note && <Alert tone="info">{note}</Alert>}
      {done && <div role="status" className="space-y-2">
        <p className="font-medium text-slate-800">{done.copied && <span className="text-emerald-700"><AppIcon n="checkCircle" /> </span>}{t(done.copied ? "chat.hand.copied" : "chat.hand.byHand")}</p>
        <div className="flex flex-wrap gap-2">
          {CHATS.map((c) => <a key={c.name} href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 px-3 font-semibold text-slate-800 hover:bg-slate-50"><bdi>{c.name}</bdi> <AppIcon n="external" /></a>)}
        </div>
        {done.used < done.of && <p className="text-xs text-slate-500">{t(topic.trim() ? "chat.hand.partTopic" : "chat.hand.part", { n: done.used, of: done.of })}</p>}
        {done.preset === "cards" && <p className="text-xs text-slate-500">{t("chat.hand.cardsBack")}</p>}
        <details open={!done.copied} className="text-xs text-slate-600">
          <summary className="cursor-pointer">{t("chat.hand.see")}</summary>
          <Textarea readOnly rows={6} dir="auto" value={done.text} onFocus={(e) => e.currentTarget.select()} aria-label={t("chat.hand.see")} className="mt-1 text-xs" />
        </details>
        <p className="text-xs text-slate-500">{t("chat.hand.privacy")}</p>
      </div>}
    </section>
  );
}
