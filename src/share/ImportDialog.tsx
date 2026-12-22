/**
 * "Save to my Havruta": choose one of my courses (or make a personal one) and import the shared item.
 * Opened by the app once it is unlocked and a shared link left an item waiting (see pending.ts),
 * or directly with an item read from a .havruta.json file.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { courseName } from "../courses/prefs";
import { useFocusTrap } from "../components/useFocusTrap";
import { Alert, Button, Input, Select } from "../components/ui";
import { toast } from "../components/fx";
import { go } from "../components/hooks";
import { createLocalCourse, isLocalCourse } from "../courses/local";
import { isDemo } from "../demo/mode";
import { decodeItem } from "./codec";
import { importShared } from "./importItem";
import { shareCount } from "./ShareDialog";
import { clearPending, pendingPayload } from "./pending";
import type { SharedItem } from "./payload";
import { AppIcon } from "../components/ui/AppIcons";

export default function ImportDialog({ item: given, onDone }: { item?: SharedItem; onDone: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [item, setItem] = useState<SharedItem | null>(given ?? null);
  const [err, setErr] = useState("");
  const courses = useLiveQuery(() => db.courses.toArray(), []);
  const [target, setTarget] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => { if (!given) clearPending(); onDone(); };
  useFocusTrap(box, true, close);

  useEffect(() => {
    if (given) return;
    const p = pendingPayload();
    if (!p) { onDone(); return; }
    decodeItem(p).then((i) => { if (i.t === "free") { clearPending(); onDone(); } else setItem(i); }, () => { clearPending(); setErr(t("shared.errBad")); });
  }, [given]); // eslint-disable-line react-hooks/exhaustive-deps

  // Grading comments are only shown in courses the user teaches.
  const fits = (l: NonNullable<typeof courses>) => (item?.t === "rubric" && l.some((c) => c.role === "staff") ? l.filter((c) => c.role === "staff") : l);
  // Default: the course whose name matches the item's course label, else a new personal course.
  useEffect(() => {
    if (!item || !courses || target) return;
    const code = item.t === "starter" ? item.code : undefined;
    const match = fits(courses).find((c) => !!item.course && (c.fullname === item.course || c.shortname === item.course)) ?? (code ? courses.filter((c) => c.courseCode === code).sort((a, b) => (b.semester ?? "").localeCompare(a.semester ?? ""))[0] : undefined);
    setTarget(match ? match.id : "new");
    if (!match) setNewName(item.course || item.title);
  }, [item, courses]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!item) return;
    setBusy(true);
    try {
      const courseId = target === "new" ? (await createLocalCourse(newName || item.title || t(`shared.kind.${item.t}`))).id : target;
      // A course made for grading comments is one the user teaches, otherwise they would have nowhere to appear.
      if (target === "new" && item.t === "rubric") await db.courses.update(courseId, { role: "staff" });
      const { tab, count, skipped } = await importShared(item, courseId, undefined, (term) => t(`scan.moed.${term}`));
      if (!given) clearPending();
      toast(item.t === "starter" ? (skipped?.length ? t("scan.savedExcept", { list: skipped.map((k) => t(`scan.kinds.${k}`)).join(", ") }) : t("starter.done")) : t("importItem.done", { n: count, kind: t(`shared.kind.${item.t}`) }));
      onDone();
      go(`course/${encodeURIComponent(courseId)}?tab=${tab}`);
    } catch {
      setErr(t("importItem.failed"));
    } finally { setBusy(false); }
  }

  const mine = fits(courses ?? []).slice().sort((a, b) => Number(isLocalCourse(b)) - Number(isLocalCourse(a)) || a.fullname.localeCompare(b.fullname));
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4">
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="import-title" tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <h2 id="import-title" className="font-bold"><AppIcon n="save" /> {t("importItem.title")}</h2>
        {err && <Alert tone="error">{err}</Alert>}
        {!item && !err && <p className="text-sm text-slate-500">{t("shared.opening")}</p>}
        {item && (
          <>
            <p className="text-sm text-slate-700"><span className="font-semibold" dir="auto">{item.title || t(`shared.kind.${item.t}`)}</span> · {t(`shared.kind.${item.t}`)} · {t("importItem.items", { n: shareCount(item) })}</p>
            {item.t === "starter" && <p className="text-xs text-slate-600">{t("starter.merge")}</p>}
            {isDemo() && <Alert tone="warn">{t("importItem.demo")}</Alert>}
            <label className="block text-xs font-medium text-slate-600" htmlFor="import-course">{t("importItem.where")}</label>
            <Select id="import-course" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="new">{t("importItem.newCourse")}</option>
              {mine.map((c) => <option key={c.id} value={c.id}>{isLocalCourse(c) ? "" : ""}{courseName(c)}</option>)}
            </Select>
            {target === "new" && <Input aria-label={t("importItem.newName")} placeholder={t("importItem.newName")} value={newName} onChange={(e) => setNewName(e.target.value)} dir="auto" />}
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {item && <Button onClick={() => void save()} disabled={busy || !target || (target === "new" && !newName.trim())}><AppIcon n="save" /> {t("importItem.save")}</Button>}
          <Button variant="ghost" onClick={close}>{t("common.cancel")}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
