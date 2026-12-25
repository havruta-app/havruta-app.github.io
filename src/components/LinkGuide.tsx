/**
 * What Moodle's last page looks like and which line on it to copy, drawn rather than photographed: no one's name is in it,
 * and it fits every screen, language and theme. The phone and the computer differ in how a link is copied.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Tabs } from "./Tabs";
import { AppIcon } from "./ui/AppIcons";

/** ext: the extension is offered on this screen, so the note may point to it. */
export function LinkGuide({ ext = true }: { ext?: boolean }) {
  const { t } = useTranslation();
  const [on, setOn] = useState<"phone" | "computer">(() => (matchMedia("(pointer: coarse)").matches ? "phone" : "computer"));
  const k = (x: string) => t(`connect.link.guide.${x}`);
  return (
    <div className="space-y-2" data-link-guide={on}>
      <Tabs value={on} onChange={setOn} items={[{ id: "phone", label: k("phone") }, { id: "computer", label: k("computer") }]} />
      <div role="img" aria-label={t("connect.link.guide.alt", { line: k("line"), copy: k("copy") })} className={`mx-auto overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm ${on === "phone" ? "max-w-[17rem]" : "max-w-md"}`}>
        <div className="flex items-center gap-2 bg-slate-100 px-3 py-2 text-xs text-slate-500"><AppIcon n={on === "phone" ? "x" : "lock"} /><span dir="ltr" className="min-w-0 truncate">moodle…/admin/tool/mobile/launch</span></div>
        <div className="space-y-3 px-3 pb-4 pt-3 text-center">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-start text-xs text-emerald-800">{k("ok")}</div>
          <span className="inline-block rounded-lg bg-slate-200 px-3 py-1 text-xs text-slate-600">{k("courses")}</span>
          <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-2">
            <p className="text-sm font-bold text-brand-700 underline">{k("line")}</p>
            <p className="mt-1 text-xs font-semibold text-amber-800"><AppIcon n="pointer" /> {k(on === "phone" ? "press" : "right")}</p>
          </div>
          <div className="mx-auto w-fit max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-start text-xs text-slate-500 shadow-md">
            <p className="px-3 py-1.5">{k("openTab")}</p>
            <p className="bg-emerald-600 px-3 py-1.5 font-bold text-white"><AppIcon n="copy" /> {k("copy")}</p>
            <p className="px-3 py-1.5">{k("other")}</p>
          </div>
        </div>
      </div>
      <p className="text-xs text-slate-600">{k(on === "phone" ? "phoneNote" : ext ? "computerNote" : "computerNoteOnly")}</p>
    </div>
  );
}
