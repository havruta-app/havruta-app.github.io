import { useState } from "react";
import { useTranslation } from "react-i18next";
import { buildDebugReport } from "../diag/debugReport";
import { Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** One click: a log a student can send with a bug report, with nothing personal in it. */
export function DebugLogCard() {
  const { t } = useTranslation();
  const [preview, setPreview] = useState("");
  const [copied, setCopied] = useState(false);
  const download = (text: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `havruta-debug-${new Date().toISOString().slice(0, 10)}.txt` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="file" /> {t("debug.title")}</h2>
      <p className="text-sm text-slate-600">{t("debug.intro")}</p>
      <ul className="grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
        <li><AppIcon n="checkCircle" /> {t("debug.has")}</li>
        <li><AppIcon n="ban" /> {t("debug.hasNot")}</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button onClick={async () => { const r = await buildDebugReport(); setPreview(r); download(r); }}><AppIcon n="download" /> {t("debug.export")}</Button>
        <Button variant="subtle" onClick={async () => { const r = preview || (await buildDebugReport()); setPreview(r); await navigator.clipboard.writeText(r); setCopied(true); }}>{copied ? <><AppIcon n="check" /> {t("common.copied")}</> : t("debug.copy")}</Button>
      </div>
      {preview && <pre dir="ltr" className="max-h-60 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{preview}</pre>}
    </Card>
  );
}
