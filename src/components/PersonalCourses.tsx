import { Suspense, lazy, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createLocalCourse } from "../courses/local";
import { Alert, Button, Input } from "./ui";
import { go } from "./hooks";
import type { SharedItem } from "../share/payload";
import { AppIcon } from "./ui/AppIcons";

const ImportDialog = lazy(() => import("../share/ImportDialog"));

/** "New personal course": a name, and the course opens on its notes. */
export function AddLocalCourse({ primary, onAdded }: { primary?: boolean; onAdded?: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(!!primary);
  const [name, setName] = useState("");
  const fromPdf = useRef(false);
  if (!open) return <Button variant="subtle" onClick={() => setOpen(true)}><AppIcon n="plus" /> {t("local.add")}</Button>;
  return (
    <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!name.trim()) return;
      const c = await createLocalCourse(name);
      setName(""); onAdded?.();
      go(`course/${encodeURIComponent(c.id)}?tab=notes${fromPdf.current ? "&view=syllabus&scan=1" : ""}`);
      fromPdf.current = false;
    }}>
      <Input className="min-w-0 flex-1" required autoFocus={!primary} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("local.namePh")} aria-label={t("local.name")} dir="auto" />
      <Button type="submit" variant={primary ? "primary" : "subtle"} onClick={() => { fromPdf.current = false; }}>{t("local.create")}</Button>
      <Button type="submit" variant="ghost" onClick={() => { fromPdf.current = true; }}><AppIcon n="file" /> {t("scan.create")}</Button>
    </form>
  );
}

/** Import a .havruta.json file that someone sent (the fallback when a link is too long). */
export function ImportFileButton() {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  const [item, setItem] = useState<SharedItem | null>(null);
  const [err, setErr] = useState("");
  return (
    <>
      <input ref={ref} type="file" accept=".json,application/json" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (!f) return;
        setErr("");
        try { const { fromFile } = await import("../share/codec"); setItem(await fromFile(f)); } catch { setErr(t("local.badFile")); }
      }} />
      <Button variant="ghost" onClick={() => ref.current?.click()}><AppIcon n="download" /> {t("local.importFile")}</Button>
      {err && <Alert tone="error">{err}</Alert>}
      {item && <Suspense fallback={null}><ImportDialog item={item} onDone={() => setItem(null)} /></Suspense>}
    </>
  );
}
