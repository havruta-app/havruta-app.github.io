/**
 * Share a cheat sheet, deck or quiz: a link that carries the item itself, a ready WhatsApp message in the
 * interface language, and a .havruta.json file as a fallback. Loaded only when the dialog opens.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useFocusTrap } from "../components/useFocusTrap";
import { Alert, Button, Textarea } from "../components/ui";
import { toast } from "../components/fx";
import { whatsappUrl } from "../social/share";
import { encodeItem, fileName, relayShareUrl, shareUrl, toFile } from "./codec";
import { LIMITS, type SharedItem } from "./payload";
import { track } from "../usageLazy";
import { AppIcon } from "../components/ui/AppIcons";

const MAX_RELAY_CHARS = 48_000; // same limit as relay.ts, kept here so the dialog does not load it early

export function shareCount(item: SharedItem): number {
  return item.t === "starter" ? item.weights.length + item.quotas.length + item.exams.length + item.topics.length + item.links.length : item.t === "rubric" ? item.set.items.length : item.t === "deck" ? item.cards.length : item.t === "quiz" ? item.qs.length : item.t === "cheatsheet" ? item.groups.reduce((n, g) => n + g.notes.length, 0) : item.t === "chapters" ? item.recs.reduce((n, r) => n + r.marks.length, 0) : 1;
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export default function ShareDialog({ item, onClose }: { item: SharedItem; onClose: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const [link, setLink] = useState<string | null>(null);
  const [tooBig, setTooBig] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState(() => t(`shareItem.msg.${item.t}`, { n: shareCount(item), course: item.course || item.title }));
  const [manual, setManual] = useState("");

  useEffect(() => {
    encodeItem(item).then((p) => { if (p.length > LIMITS.linkChars) setTooBig(p); else setLink(shareUrl(p)); },
      (e: Error) => setErr(e.message === "TOO_LARGE" ? t("shareItem.huge") : t("shareItem.failed")));
  }, [item, t]);

  const full = link ? `${msg.trim()} ${link}` : "";
  const doCopy = async (text: string) => { track("share-link"); if (await copy(text)) toast(t("common.copied")); else setManual(text); };
  const download = () => {
    const url = URL.createObjectURL(toFile(item));
    const a = Object.assign(document.createElement("a"), { href: url, download: fileName(item) });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="share-title" tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center gap-2">
          <h2 id="share-title" className="flex-1 font-bold"><AppIcon n="upload" /> {t("shareItem.title", { kind: t(`shared.kind.${item.t}`) })}</h2>
          <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>
        </div>
        {err && <Alert tone="error">{err}</Alert>}
        {tooBig && !link && (
          <div className="space-y-2">
            <Alert tone="warn">{t("shareItem.tooBig")}</Alert>
            {tooBig.length <= MAX_RELAY_CHARS ? (
              <>
                <p className="text-xs text-slate-600">{t("shareItem.relayExplain")}</p>
                <Button disabled={busy} onClick={async () => {
                  setBusy(true); setErr("");
                  try { const { publishShare } = await import("./relay"); setLink(relayShareUrl(await publishShare(tooBig))); }
                  catch (e) { setErr(t((e as Error).message === "NO_RELAYS" ? "shareItem.relayDemo" : "shareItem.relayFailed")); }
                  finally { setBusy(false); }
                }}>{busy ? t("shareItem.relayBusy") : <><AppIcon n="globe" /> {t("shareItem.relayMake")}</>}</Button>
              </>
            ) : <p className="text-xs text-slate-600">{t("shareItem.fileOnly")}</p>}
          </div>
        )}
        {link && (
          <>
            <label className="block text-xs font-medium text-slate-600" htmlFor="share-msg">{t("shareItem.message")}</label>
            <Textarea id="share-msg" rows={3} dir="auto" value={msg} onChange={(e) => setMsg(e.target.value)} />
            <div className="grid gap-2">
              <a className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 font-semibold text-white" href={whatsappUrl(full)} target="_blank" rel="noopener noreferrer"><AppIcon n="chat" /> {t("shareItem.whatsapp")}</a>
              {typeof navigator.share === "function" && (
                <Button variant="subtle" onClick={() => navigator.share({ title: item.title, text: msg.trim(), url: link }).catch(() => {})}><AppIcon n="phone" /> {t("shareItem.native")}</Button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="subtle" onClick={() => void doCopy(full)}><AppIcon n="copy" /> {t("shareItem.copyAll")}</Button>
                <Button variant="subtle" onClick={() => void doCopy(link)}><AppIcon n="link" /> {t("shareItem.copyLink")}</Button>
              </div>
            </div>
            {manual && (
              <div className="space-y-1">
                <p className="text-xs text-slate-500">{t("shareItem.copyManual")}</p>
                <Textarea readOnly rows={3} value={manual} onFocus={(e) => e.currentTarget.select()} autoFocus dir="ltr" />
              </div>
            )}
            <p className="text-xs text-slate-500">{t("shareItem.privacy")}</p>
          </>
        )}
        <Button variant="ghost" onClick={download}><AppIcon n="download" /> {t("shareItem.file")}</Button>
      </div>
    </div>,
    document.body,
  );
}
