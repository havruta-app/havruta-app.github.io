/** "Clean the calendar": choose what goes, with a way back. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV } from "../db/db";
import { HIDE_MOODLE, LAST_CLEAR, PARTS, calendarCounts, clearCalendar, undoClear, type Part } from "../calendar/clear";
import { Modal } from "./Modal";
import { Button } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export default function ClearCalendar({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [on, setOn] = useState<Record<Part, boolean>>({ classes: true, blocks: true, items: true });
  const [moodle, setMoodle] = useState(false);
  const got = useLiveQuery(async () => ({ n: await calendarCounts(), hidden: await getKV<boolean>(HIDE_MOODLE, false), last: await getKV<{ at: number } | null>(LAST_CLEAR, null) }), []);
  if (!got) return null;
  const parts = PARTS.filter((p) => on[p] && got.n[p] > 0), total = parts.reduce((s, p) => s + got.n[p], 0);
  const undo = async () => { await undoClear(); toast(t("calclear.restored")); };
  const run = async () => { await clearCalendar(parts, moodle); onClose(); toast(t("calclear.done"), 9000, { label: t("dnd.undo"), run: () => void undo() }); };
  const row = (key: string, checked: boolean, set: (v: boolean) => void, label: string, disabled = false, hint = "") => (
    <label key={key} className={`flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-sm ${disabled ? "text-slate-400" : "text-slate-800"}`}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => set(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-700" />
      <span className="min-w-0"><span className="block font-medium">{label}</span>{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
    </label>
  );
  return (
    <Modal title={t("calclear.title")} onClose={onClose}>
      <div className="space-y-2">
        {PARTS.map((p) => row(p, on[p], (v) => setOn({ ...on, [p]: v }), t(`calclear.${p}`, { count: got.n[p] }), !got.n[p], p === "items" ? t("calclear.itemsHint") : ""))}
        {!got.hidden && row("moodle", moodle, setMoodle, t("calclear.moodle"), false, t("calclear.moodleHint"))}
      </div>
      <p className="text-xs text-slate-500">{t("calclear.note")}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={!total && !moodle} onClick={() => void run()}><AppIcon n="trash" /> {t("calclear.run")}</Button>
        <Button variant="subtle" onClick={onClose}>{t("common.cancel")}</Button>
        {got.last && <Button variant="subtle" onClick={() => void undo().then(onClose)}><AppIcon n="undo" /> {t("calclear.undoLast")}</Button>}
      </div>
    </Modal>
  );
}
