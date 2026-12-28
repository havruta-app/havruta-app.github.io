/** The address of an open PDF: `#/pdf/f/<file>` for the student's own, `#/pdf/m/<course>?u=…` for a file of the course. */
import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { Alert, Button } from "../components/ui";
import { db } from "../db/db";
import { hash } from "../notes/disk";
import { fileHref, leaveStudio, whereOf } from "../pdf-studio/open";
import { use, type Session, type Source } from "../pdf-studio/session";
import Studio from "../pdf-studio/Studio";
import { useClaim } from "../workspace/claim";
import { PaneRouteContext, useInUse, usePane } from "../workspace/pane";
import { isSplit, subscribe } from "../workspace/workspaceStore";

const FarFile = lazy(() => import("../sync/FarFile"));

export default function PdfPage() {
  const { t } = useTranslation(), pane = usePane(), [addr, setAddr] = useState(pane.hash), inUse = useInUse(), id = useContext(PaneRouteContext);
  useEffect(() => pane.listen(() => setAddr(pane.hash())), [pane]);
  const where = useMemo(() => whereOf(addr), [addr]), key = !where ? "" : where.kind === "file" ? where.id : `moodle-${hash(`${where.courseId}|${where.url.split("?")[0]}`)}`;
  const rec = useLiveQuery(async () => (key ? ((await db.myFiles.get(key)) ?? null) : null), [key]), known = rec !== undefined;
  // Written on or kept on another device, and not here yet: it is brought first, so the marks are there.
  const far = useLiveQuery(async () => { const r = rec === null ? await db.syncRows.get(["files", `file:${key}`]) : undefined; return !!r && !r.deletedAt && !(r.keep as { here?: boolean } | undefined)?.here; }, [key, rec === null]), [skip, setSkip] = useState("");
  const wait = rec === null && (far === undefined || (far && skip !== key));
  const { takenBy, goThere } = useClaim(`pdf:${key}`), [s, setS] = useState<Session | null>(null), course = rec?.courseId ?? (where?.kind === "moodle" ? where.courseId : "general");
  // The last of them: a file that was just brought may be known to the list a moment before it is seen here.
  useEffect(() => {
    if (!where || !known || wait || takenBy || (where.kind === "file" && !rec)) return;
    const src: Source = where.kind === "file" ? { id: key, name: rec!.name, courseId: rec!.courseId } : { id: key, name: /\.pdf$/i.test(where.name) ? where.name : `${where.name}.pdf`, courseId: where.courseId, load: async () => { const { pdfBytes } = await import("../pdf-studio/moodle"); return pdfBytes(where.courseId, where.url, where.name); } };
    const u = use(src); setS(u.s); return () => { setS(null); u.leave(); };
  }, [key, known, !!takenBy, wait, where?.kind === "file" && !rec]); // eslint-disable-line react-hooks/exhaustive-deps
  const [split, setSplit] = useState(isSplit); useEffect(() => subscribe(() => setSplit(isSplit())), []);
  const mark = useRef<HTMLDivElement>(null), [at, setAt] = useState<{ top: number; left: number; right: number } | null>(null);
  // On a computer the studio stands where the page would: under the bar at the top and beside the menu. A tablet and a phone give it all of the screen.
  useLayoutEffect(() => {
    const el = mark.current; if (!el || split) return;
    const see = () => { const m = document.getElementById("main"), box = m?.parentElement?.getBoundingClientRect(); if (!box || innerWidth < 1280) return setAt({ top: 0, left: 0, right: 0 }); const bars = [...m!.parentElement!.children].filter((x) => x !== m && !(x.compareDocumentPosition(m!) & Node.DOCUMENT_POSITION_PRECEDING)).reduce((n, x) => Math.max(n, getComputedStyle(x).position === "sticky" ? x.getBoundingClientRect().height : 0), 0); setAt({ top: bars, left: box.left, right: innerWidth - box.right }); };
    see(); const ro = new ResizeObserver(see); ro.observe(document.getElementById("main")!.parentElement!); addEventListener("resize", see); return () => { ro.disconnect(); removeEventListener("resize", see); };
  }, [split]);
  useEffect(() => { document.documentElement.toggleAttribute("data-ps-open", !split && !!s); return () => document.documentElement.removeAttribute("data-ps-open"); }, [split, s]);

  const missing = !where || (known && where.kind === "file" && !rec);
  if (far && wait) return <Suspense fallback={null}><FarFile key={key} id={key} onSkip={where?.kind === "moodle" ? { label: t("pdfst.original"), run: () => setSkip(key) } : { label: t("pdfst.close"), run: () => leaveStudio() }} /></Suspense>;
  if (missing && wait) return null;
  if (missing) return <div className="mx-auto max-w-lg space-y-3 pt-6"><Alert tone="info">{t("pdfst.err.gone")}</Alert><Button onClick={() => leaveStudio()}>{t("pdfst.close")}</Button></div>;
  if (takenBy) return <div className="mx-auto max-w-lg space-y-3 pt-6"><Alert tone="info">{t("pdfst.otherPane")}</Alert><Button onClick={goThere}>{t("pdfst.goThere")}</Button></div>;
  const original = where.kind === "moodle" ? [{ icon: "external", label: t("pdfst.original"), run: () => void import("../components/Materials").then((m) => m.openFile(where.courseId, { fileurl: where.url, filename: where.name })) }] : [];
  const body = s && <Studio key={s.id} s={s} courseId={course} inUse={inUse} onBack={() => leaveStudio(where.kind === "file" ? `#/notebooks/${encodeURIComponent(rec?.notebookId ?? course)}` : `#/course/${encodeURIComponent(course)}`)} onOpen={(n) => pane.replace(fileHref(n))} menu={original} chip={rec?.dir?.split("/").pop() || undefined} />;
  return <div ref={mark} className={split ? "ps-pane" : "h-[70dvh]"} data-pane-id={id ?? undefined}>{split ? body : body && at && createPortal(<div className="ps-window" style={{ top: at.top, left: at.left, right: at.right }}>{body}</div>, document.body)}</div>;
}
