/**
 * Connecting Moodle is easiest on a computer, but links from WhatsApp open on the phone. This sends the address to
 * the person's own chat or mail. It goes through their apps: Havruta never sees a number or an address.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SITE_URL, whatsappUrl } from "../social/share";
import { INSTITUTIONS } from "../moodle/institutions";
import { Button } from "./ui";
import { Modal } from "./Modal";
import { AppIcon } from "./ui/AppIcons";

/** The page they came from (/technion, /tau, /msc…): its link opens the same page on the computer. */
export function computerLink(from = cameFrom()): string {
  return SITE_URL + (/^[a-z]{2,20}$/.test(from) ? from : "");
}

function cameFrom() { try { return sessionStorage.getItem("havruta.from") ?? ""; } catch { return ""; } }

const row = "flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 px-4 text-start text-sm font-medium text-slate-800 transition hover:bg-slate-50 active:scale-[0.98]";

export default function ToComputer({ onClose, onHere }: { onClose: () => void; onHere?: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<boolean | null>(null);
  // There a username and password are enough, so nothing has to wait for a computer.
  const phoneIsFine = !!INSTITUTIONS.find((i) => i.id === `il-${cameFrom()}`)?.passwordFirst;
  const link = computerLink(), text = `${t("toComputer.message")}\n${link}`;
  return (
    <Modal title={t("toComputer.title")} onClose={onClose}>
      <p className="text-sm leading-relaxed text-slate-600">{t(phoneIsFine ? "toComputer.whyEither" : "toComputer.why")}</p>
      {phoneIsFine && onHere && <Button className="w-full" onClick={onHere}>{t("toComputer.hereNow")}</Button>}
      <div className="space-y-2">
        <a className={row} href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer"><AppIcon n="chat" /><span>{t("toComputer.whatsapp")}<span className="block text-xs font-normal text-slate-500">{t("toComputer.whatsappHint")}</span></span></a>
        <a className={row} href={`mailto:?subject=${encodeURIComponent(t("toComputer.subject"))}&body=${encodeURIComponent(text)}`}><AppIcon n="mail" /> {t("toComputer.mail")}</a>
        <button type="button" className={row} onClick={() => { navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false)); }}>
          <AppIcon n={copied ? "check" : "link"} /> <span role="status">{copied ? t("common.copied") : t("toComputer.copy")}</span>
        </button>
      </div>
      <p dir="ltr" className={`select-all break-all text-center text-xs ${copied === false ? "font-semibold text-slate-800" : "text-slate-500"}`}>{link}</p>
      <p className="text-xs text-slate-500">{t("toComputer.after")}</p>
      {onHere && !phoneIsFine && <button type="button" onClick={onHere} className="min-h-10 w-full text-sm font-medium text-brand-700 hover:underline">{t("toComputer.here")}</button>}
    </Modal>
  );
}
