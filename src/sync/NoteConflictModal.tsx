/** The two versions of a note side by side (one above the other on a phone), and what to do with them. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../components/Modal";
import { toast } from "../components/fx";
import { Alert, Button, formatDate } from "../components/ui";
import { blocks, keepBoth, keepOne, settle, weave, type Pair, type Pick2 } from "./noteConflict";

const BOTH: Pick2 = { mine: true, theirs: true };
export default function NoteConflictModal({ pair, onClose, onOpen }: { pair: Pair; onClose: () => void; /** The note that stays, when it isn't the open one. */ onOpen?: (id: string) => void }) {
  const { t, i18n } = useTranslation(), { note, copy, here } = pair, mineIs = here === "copy" ? "copy" : "note", otherIs = mineIs === "copy" ? "note" : "copy", mine = pair[mineIs], theirs = pair[otherIs];
  const name = (w: "note" | "copy") => (w === "copy" ? copy.conflictDeviceName : copy.conflictKeptName) || t("devices.clash.other");
  const left = here ? t("devices.clash.here") : t("devices.clash.from", { name: name(mineIs) }), right = t("devices.clash.from", { name: name(otherIs) });
  const list = useMemo(() => blocks(mine.body, theirs.body), [mine.body, theirs.body]), [merging, setMerging] = useState(false), [picks, setPicks] = useState<Record<number, Pick2>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState(false);
  const pick = (i: number) => picks[i] ?? BOTH, flip = (i: number, side: keyof Pick2) => setPicks({ ...picks, [i]: { ...pick(i), [side]: !pick(i)[side] } });
  const end = async (f: () => Promise<unknown>, said: string, to = note.id) => { setBusy(true); setErr(false); try { await f(); toast(t(said)); onClose(); onOpen?.(to); } catch (e) { console.warn("note conflict", e); setErr(true); setBusy(false); } };
  const side = (i: number, which: keyof Pick2, lines: string[]) => {
    const label = which === "mine" ? left : right, on = pick(i)[which];
    return (
      <div data-side={which} className={`min-w-0 rounded-lg border p-2 ${which === "mine" ? "border-brand-100 bg-brand-50" : "border-amber-200 bg-amber-50"} ${merging && !on ? "opacity-50" : ""}`}>
        {merging && lines.length > 0 ? <label className="mb-1 flex min-h-9 items-center gap-2 text-xs font-medium"><input type="checkbox" className="h-4 w-4 shrink-0" checked={on} onChange={() => flip(i, which)} /><span className="min-w-0 truncate">{label}</span></label> : <p className="mb-1 truncate text-xs font-medium text-slate-600 sm:hidden">{label}</p>}
        {lines.length ? <Lines l={lines} /> : <p className="text-xs text-slate-500">{t("devices.clash.nothing")}</p>}
      </div>
    );
  };
  return (
    <Modal title={t("devices.clash.compare")} onClose={onClose} wide>
      <div data-note-conflict className="space-y-3">
        <div className="hidden gap-2 text-sm font-semibold text-slate-800 sm:grid sm:grid-cols-2"><p className="min-w-0 truncate">{left}</p><p className="min-w-0 truncate">{right}</p></div>
        {mine.title !== theirs.title && note.title !== copy.title && !copy.title.startsWith(note.title) && <p className="text-xs text-slate-600"><bdi>{mine.title}</bdi> · <bdi>{theirs.title}</bdi></p>}
        <ol className="space-y-2 text-sm">
          {list.map((b, i) => <li key={i}>{"same" in b ? <Same l={b.same} /> : <div data-changed className="grid gap-2 sm:grid-cols-2">{side(i, "mine", b.mine)}{side(i, "theirs", b.theirs)}</div>}</li>)}
        </ol>
        <p className="text-xs text-slate-500">{t(merging ? "devices.clash.mergeHint" : "devices.clash.hint")} {copy.conflictDetectedAt ? <span className="tabular-nums">{formatDate(copy.conflictDetectedAt, i18n.language)}</span> : null}</p>
        {err && <Alert tone="error">{t("devices.clash.failed")}</Alert>}
        {merging ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void end(() => settle(note.id, copy.id, { title: note.title, body: weave(list, pick) }), "devices.clash.merged")}>{t("devices.clash.mergeGo")}</Button>
            <Button variant="subtle" disabled={busy} onClick={() => setMerging(false)}>{t("common.back")}</Button>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button disabled={busy} onClick={() => setMerging(true)}>{t("devices.clash.merge")}</Button>
            <Button variant="subtle" disabled={busy} onClick={() => void end(() => keepBoth(copy.id), "devices.clash.keptBoth", copy.id)}>{t("devices.clash.both")}</Button>
            <Button variant="subtle" disabled={busy} onClick={() => void end(() => keepOne(pair, mineIs), "devices.clash.kept")}>{here ? t("devices.clash.mine") : t("devices.clash.keepFrom", { name: name(mineIs) })}</Button>
            <Button variant="subtle" disabled={busy} onClick={() => void end(() => keepOne(pair, otherIs), "devices.clash.kept")}>{here ? t("devices.clash.theirs") : t("devices.clash.keepFrom", { name: name(otherIs) })}</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
const Lines = ({ l }: { l: string[] }) => <>{l.map((x, i) => <p key={i} dir="auto" className="min-w-0 whitespace-pre-wrap break-words">{x || " "}</p>)}</>;
/** What is the same is only there to show the place. */
function Same({ l: all }: { l: string[] }) {
  const { t } = useTranslation(), [open, setOpen] = useState(false), from = all.findIndex((x) => x.trim()), l = from < 0 ? [] : all.slice(from, all.length - [...all].reverse().findIndex((x) => x.trim())); // empty lines at the edges only leave holes
  if (!l.length) return null;
  if (l.length <= 3 || open) return <div className="px-2 text-slate-500"><Lines l={l} /></div>;
  return <div className="px-2 text-slate-500"><Lines l={l.slice(0, 1)} /><button type="button" className="act my-1" onClick={() => setOpen(true)}>{t("devices.clash.sameLines", { count: l.length - 2 })}</button><Lines l={l.slice(-1)} /></div>;
}
