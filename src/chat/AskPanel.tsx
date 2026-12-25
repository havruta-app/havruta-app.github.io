/** The assistant beside whatever is on screen: a side panel on a computer, the whole screen on a phone. */
import { useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { courseName } from "../courses/prefs";
import { AiChat, type AiPreset } from "../components/AiChat";
import { useFocusTrap } from "../components/useFocusTrap";
import { AppIcon } from "../components/ui/AppIcons";
import { KB } from "../help/kb";
import DuoMoodAvatar from "../components/ui/DuoMoodAvatar";
import "./ask.css";
import type { AskDetail } from "./open";
import type { Source } from "./sources";

export default function AskPanel({ ask, onClose }: { ask: AskDetail; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "he" ? "he" : "en";
  const course = useLiveQuery(async () => (ask.courseId ? (await db.courses.get(ask.courseId)) ?? null : null), [ask.courseId]);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, course !== undefined, onClose);
  const extra = useMemo((): Source[] => [
    ...(ask.quote ? [{ id: "quote", kind: "extra" as const, label: ask.quote.label, text: `# The student is asking about this passage from ${ask.quote.label}\n${ask.quote.text}`, size: ask.quote.text.length }] : []),
    // How the app works: the same articles the offline helper uses.
    ...(ask.place === "help" || ask.place === "general" ? [{ id: "help", kind: "help" as const, label: t("chat.srcHelp"), size: KB.length * 300, load: async () => KB.map((a) => ({ label: a[lang].t, text: `${a[lang].t}\n${a[lang].s.split(" | ").join("\n")}`, find: a[lang].k, go: { to: "help" as const, id: a.id } })) }] : []),
  ], [ask, lang, t]);
  if (course === undefined) return null;
  const staff = course?.role === "staff", place = staff && ask.place !== "pdf" ? "staff" : ask.place;
  const title = course ? courseName(course) : t(ask.place === "help" ? "chat.helpTitle" : "chat.allCourses");
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 print:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="ask-title" tabIndex={-1} data-ask-panel
        className="ask-panel flex h-[100dvh] w-full flex-col bg-white shadow-xl outline-none sm:w-[30rem]">
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2" style={{ paddingTop: "max(.5rem, env(safe-area-inset-top))" }}>
          <DuoMoodAvatar mood="welcome" size={40} />
          <div className="min-w-0 flex-1"><h2 id="ask-title" className="truncate font-bold text-slate-900">{title}</h2><p className="truncate text-xs text-slate-500">{t(`chat.place.${place}`)}</p></div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><AppIcon n="x" /></button>
        </div>
        <div className="min-h-0 flex-1">
          {/* A course has one history, whether it was opened from its AI tab or from here. */}
          <AiChat key={`${ask.courseId ?? ask.place}:${lang}`} fill scope={course ? `course:${course.id}` : "all"} about={course ? `${title} (${course.shortname})` : title} who={staff ? "staff" : "student"}
            courseId={course?.id} everything={!course} extra={extra} seed={ask.seed} shareTitle={`${title} — AI`} onJump={onClose}
            presets={t(`chatPresets.${place}`, { returnObjects: true }) as AiPreset[]} />
        </div>
      </div>
    </div>, document.body);
}
