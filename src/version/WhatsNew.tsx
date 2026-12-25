/**
 * "What's new" after an update: one calm line on the home screen, and a short list behind it.
 * Closing either one marks this release as seen on this device, so it does not come back.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../components/Modal";
import { Button } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { RELEASES, releasesSince } from "./releases";
import { markSeen, RELEASE } from "./seen";

/** 2.0.0 reads as 2.0. */
const short = (v: string) => v.replace(/^(\d+\.\d+)\.0$/, "$1");

export function WhatsNewDialog({ since, onClose }: { since?: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal title={t("whatsNew.title")} onClose={onClose}>
      {(since ? releasesSince(since) : RELEASES.slice(0, 1)).map((r) => (
        <section key={r.id} data-release={r.version}>
          <p className="text-sm text-slate-500">{t("whatsNew.version", { v: short(r.version) })}</p>
          <ul className="mt-3 space-y-4">
            {r.items.map((x) => (
              <li key={x.id} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-lg text-brand-700"><AppIcon n={x.icon} /></span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-900">{t(`whatsNew.${r.id}.${x.id}.title`)}</h3>
                  <p className="text-sm leading-relaxed text-slate-600">{t(`whatsNew.${r.id}.${x.id}.body`)}</p>
                  {x.to && <a href={x.to} onClick={onClose} className="inline-flex min-h-8 items-center text-sm font-medium text-brand-700 hover:underline">{t("whatsNew.open")}</a>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Button className="w-full" onClick={onClose}>{t("whatsNew.gotIt")}</Button>
    </Modal>
  );
}

export function WhatsNewBanner({ since, onDone }: { since: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const done = () => { markSeen(); onDone(); };
  if (!releasesSince(since).length) return null;
  return (
    <>
      <div role="status" data-whats-new className="mx-auto mt-2 flex max-w-6xl items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pe-2 ps-4 text-sm text-slate-700 shadow-sm" style={{ width: "calc(100% - 2rem)" }}>
        <span className="min-w-0 flex-1"><AppIcon n="sparkles" className="text-brand-700" /> {t("whatsNew.updated", { v: short(RELEASE) })}</span>
        <button type="button" onClick={() => setOpen(true)} className="min-h-10 shrink-0 rounded-lg px-3 font-semibold text-brand-700 hover:bg-brand-50">{t("whatsNew.ask")}</button>
        <button type="button" onClick={done} aria-label={t("common.close")} className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
      </div>
      {open && <WhatsNewDialog since={since} onClose={done} />}
    </>
  );
}
