/** Assignments, exams and grades as a CSV for a Notion database. Made on the device. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadText } from "../lib/csv";
import { collectNotion, isoDay, notionCsv, type NotionRow } from "../utils/notionExport";
import { Alert, Button } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";
import { Modal } from "./Modal";

export default function NotionExport({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [personalDates, setPersonal] = useState(true);
  const [grades, setGrades] = useState(true);
  const [rows, setRows] = useState<NotionRow[] | null>(null);
  const [err, setErr] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => { let on = true; setRows(null); setErr(false); collectNotion({ personalDates, grades }).then((r) => on && setRows(r), () => on && setErr(true)); return () => { on = false; }; }, [personalDates, grades]);
  const save = () => { downloadText(`havruta-notion-${isoDay(Date.now() / 1000)}.csv`, notionCsv(rows!, i18n.language, (k) => t(`notionOut.${k}`))); setSaved(true); };
  return (
    <Modal onClose={onClose} title={<><AppIcon n="download" /> {t("notionOut.title")}</>}>
      {err && <Alert tone="error">{t("notionOut.failed")}</Alert>}
      <p className="text-sm text-slate-600">{t("notionOut.intro")}</p>
      <div className="space-y-1 text-sm">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={personalDates} onChange={(e) => { setPersonal(e.target.checked); setSaved(false); }} /> {t("notionOut.personal")}</label>
        <p className="text-xs text-slate-500">{t("notionOut.personalNote")}</p>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={grades} onChange={(e) => { setGrades(e.target.checked); setSaved(false); }} /> {t("notionOut.grades")}</label>
      </div>
      {rows && !rows.length ? <Alert tone="info">{t("notionOut.nothing")}</Alert> : <Button disabled={!rows} onClick={save}><AppIcon n="download" /> {rows ? t("notionOut.save", { count: rows.length }) : t("common.loading")}</Button>}
      {saved && <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm" role="status"><IconBadge n="check" tone="mint" size={36} /><p>{t("notionOut.tip")}</p></div>}
    </Modal>
  );
}
