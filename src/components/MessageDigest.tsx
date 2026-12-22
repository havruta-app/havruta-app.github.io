/**
 * "What's important": the sentences in recent course messages that carry a date, a change or an instruction,
 * found on the device. "Summarize with AI" sends the recent messages to the user's own AI key for short bullets.
 */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { keyPoints, type SourceMsg } from "../calendar/extract";
import { isDemo } from "../demo/mode";
import { Markdown } from "./Markdown";
import { Button } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export default function MessageDigest({ msgs }: { msgs: SourceMsg[] }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [ai, setAi] = useState("");
  const [busy, setBusy] = useState(false);
  const points = useMemo(() => keyPoints(msgs, 6), [msgs]);
  if (!points.length && !msgs.length) return null;

  async function summarize() {
    setBusy(true); setAi("");
    try {
      const recent = [...msgs].sort((a, b) => b.created - a.created).slice(0, 15);
      if (isDemo()) { await new Promise((r) => setTimeout(r, 500)); setAi(points.map((p) => `- ${p.text}`).join("\n") || "-"); return; }
      const { streamCompletion } = await import("../llm/client");
      let out = "";
      await streamCompletion({
        system: `Summarize university course messages for a student in ${i18n.language === "he" ? "Hebrew" : "English"}: at most 7 short bullet points, most actionable first (deadlines, changes of time or room, cancellations, what to prepare). Include dates. No intro, no outro. Markdown bullets only.`,
        prompt: recent.map((m) => `Date: ${new Date(m.created * 1000).toISOString().slice(0, 10)}\nSubject: ${m.subject}\n${m.text.slice(0, 2500)}`).join("\n\n---\n\n"),
        onText: (d) => { out += d; setAi(out); },
      });
    } catch (e) {
      toast((e as { code?: string }).code === "NO_KEY" ? t("suggest.noKey") : t("digest.fail"), 4500);
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 text-start">
        <span className="flex-1 text-sm font-semibold text-slate-800"><AppIcon n="sparkles" /> {t("digest.title")} {points.length > 0 && <span className="text-xs font-normal text-slate-600">· {t("digest.count", { count: points.length })}</span>}</span>
        <span aria-hidden className={`text-slate-400 transition ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {points.length ? (
            <ul className="space-y-1.5 text-sm text-slate-700">
              {points.map((p, i) => (
                <li key={i} className="flex gap-2" dir="auto"><span aria-hidden className="text-amber-700">•</span>
                  <span className="min-w-0">{p.text} <a href={`#/course/${encodeURIComponent(p.source.courseId)}?tab=forums&d=${encodeURIComponent(p.source.id)}`} className="text-xs text-brand-700 hover:underline">({p.source.subject})</a></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">{t("digest.none")}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="subtle" className="!py-1 text-xs" disabled={busy || !msgs.length} onClick={() => void summarize()}>{busy ? t("common.loading") : <><AppIcon n="sparkles" /> {t("digest.ai")}</>}</Button>
            <span className="text-[11px] text-slate-500"><AppIcon n="lock" /> {t("digest.privacy")}</span>
          </div>
          {ai && <div className="rounded-xl bg-white p-3 text-sm ring-1 ring-amber-200"><Markdown text={ai} /></div>}
        </div>
      )}
    </section>
  );
}
