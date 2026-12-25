/** Right after Moodle is connected on a computer: bring it to the phone. Everything here is optional, one click skips it. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import GoogleSync from "./GoogleSync";
import { Button } from "./ui";
import { AppIcon } from "./ui/AppIcons";

export default function AfterConnect({ count, onDone }: { count: number; onDone: (hash: string) => void }) {
  const { t } = useTranslation();
  const [synced, setSynced] = useState(false);
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h1.current?.focus({ preventScroll: true }); }, []); // the progress dialog just closed: say where we are
  const qr = () => { try { sessionStorage.setItem("havruta.scrollTo", "set-pair"); } catch { /* opens at the top */ } onDone("settings"); };
  return (
    <div data-after-connect className="mx-auto max-w-xl animate-fade-up space-y-4">
      <div>
        <p className="text-sm font-semibold text-emerald-700"><AppIcon n="checkCircle" /> {t("connect.found", { count })}</p>
        <h1 ref={h1} tabIndex={-1} className="text-2xl outline-none font-extrabold text-slate-900">{t("gsync.nextTitle")}</h1>
        <p className="text-sm text-slate-600">{t("gsync.nextSub")}</p>
      </div>
      <GoogleSync onDone={() => setSynced(true)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant={synced ? "primary" : "subtle"} onClick={() => onDone("")}>{t(synced ? "gsync.toCourses" : "gsync.skip")}</Button>
        <Button type="button" variant="ghost" onClick={qr}><AppIcon n="qr" /> {t("gsync.qr")}</Button>
      </div>
    </div>
  );
}
