/** Where others have not written yet: what one student can make now, and share with a link that opens without signing up. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppIcon, type IconName } from "./ui/AppIcons";

const btn = "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold md:min-h-10";
export function SoloStart({ courseId, icon, text, children }: { courseId?: string; icon: IconName; text: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const at = (tab: string) => (courseId ? `#/course/${encodeURIComponent(courseId)}?tab=${tab}` : tab === "study" ? "#/cards" : "#/notebooks");
  const make = [
    { icon: "notebook", label: t("solo.sheet"), href: courseId ? `#/notebooks/${encodeURIComponent(courseId)}?sheet=1` : "#/notebooks" },
    { icon: "layers", label: t("solo.cards"), href: at("study") },
    ...(courseId ? [{ icon: "box", label: t("solo.pack"), href: `#/course/${encodeURIComponent(courseId)}?pack=1` }] : []),
  ] as { icon: IconName; label: string; href: string }[];
  return (
    <div data-solo className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center">
      <span className="text-4xl text-slate-600" aria-hidden><AppIcon n={icon} /></span>
      <p className="max-w-md text-sm text-slate-700">{text}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {make.map((m, i) => <a key={m.href} href={m.href} className={`${btn} ${i ? "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50" : "bg-brand-700 text-white hover:bg-brand-800"}`}><AppIcon n={m.icon} /> {m.label}</a>)}
      </div>
      {children && <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">{children}</div>}
    </div>
  );
}
