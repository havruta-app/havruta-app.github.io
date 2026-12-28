/** "Your notebooks are only here": said once, calmly, with the button that changes it. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../../db/db";
import { isDemo } from "../../demo/mode";
import { turnBooks } from "../../notes/cloudBooks";
import { connectDisk, diskSupported } from "../../notes/disk";
import { LINKS_KEY } from "../../notes/folderLink";
import { nudgeFor } from "../../notes/semesters";
import { toast } from "../fx";
import { go } from "../hooks";
import { Button } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { useCloudBooks, useDisk, useSyncAll } from "./DiskBar";

const FINE = "havruta.books.onlyHere";
const said = (): string[] => { try { const x = JSON.parse(localStorage.getItem(FINE) ?? "[]") as unknown; return Array.isArray(x) ? x.map(String) : []; } catch { return []; } };

export function Nudge() {
  const { t } = useTranslation(), { disk } = useDisk(), c = useCloudBooks(), { run } = useSyncAll(), [fine, setFine] = useState(said), [busy, setBusy] = useState(false);
  const links = useLiveQuery(async () => { const l = await getKV<unknown>(LINKS_KEY, []); return Array.isArray(l) ? l.length : 0; }, []);
  const wrote = useLiveQuery(async () => !isDemo() && ((await db.myFiles.filter((f) => !!f.paper).count()) > 0 || (await db.notes.filter((n) => !n.deleted && !!n.body.trim()).count()) > 0), []);
  if (disk === undefined || c.cloud === undefined || links === undefined || wrote === undefined) return null;
  const kind = nudgeFor({ disk: !!disk, cloud: c.cloud, cloudOn: c.on, links, canFolder: diskSupported(), wrote, fine }); if (!kind) return null;
  const away = kind === "start" && !diskSupported(); // a phone with no cloud yet: the first step is in the settings
  const on = async () => {
    if (away) { sessionStorage.setItem("havruta.scrollTo", "set-cloud"); go("settings"); return; }
    setBusy(true);
    try { if (kind === "cloud") { await turnBooks(true); toast(t("books.nudge.done"), 5000); } else { await connectDisk(); await run({ all: true }); } }
    catch (e) { if ((e as DOMException).name !== "AbortError") toast(t(kind === "cloud" ? "books.cloudFailed" : (e as Error).message === "FOLDER_PERMISSION" ? "disk.denied" : "disk.failed"), 6000); }
    finally { setBusy(false); }
  };
  const ok = () => { const n = [...fine, kind]; setFine(n); try { localStorage.setItem(FINE, JSON.stringify(n)); } catch { /* asked again next time */ } };
  return <section className="bk-nudge" data-nudge={kind} aria-label={t("books.nudge.title")}>
    <span className="bk-nudge-icon"><AppIcon n={kind === "cloud" || away ? "cloud" : "folderOpen"} /></span>
    <div className="min-w-0 flex-1 basis-64"><h2>{t("books.nudge.title")}</h2><p>{t(`books.nudge.${away ? "phone" : kind}`, { name: c.cloud?.name ?? "" })}{kind === "cloud" && <> {t("books.nudge.open")} <bdi dir="ltr">Havruta/Notebooks</bdi></>}</p></div>
    <div className="bk-nudge-do"><Button onClick={() => void on()} disabled={busy} data-nudge-on>{t(busy ? "books.pill.busy" : away ? "books.nudge.connect" : "books.nudge.on")}</Button><button type="button" className="act" onClick={ok} data-nudge-off>{t("books.nudge.off")}</button></div>
  </section>;
}
