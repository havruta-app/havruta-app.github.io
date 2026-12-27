/**
 * "What's new" after an update: opens once on the home screen, one improvement per screen with a real picture of it.
 * Closing it in any way marks this release as seen on this device; Settings opens it again.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../components/Modal";
import { Button } from "../components/ui";
import { AppIcon, type IconName } from "../components/ui/AppIcons";
import { RELEASES, releasesSince } from "./releases";
import { markSeen } from "./seen";

/** 2.0.0 reads as 2.0. */
const short = (v: string) => v.replace(/^(\d+\.\d+)\.0$/, "$1");

function Picture({ id, icon }: { id: string; icon: IconName }) {
  const { i18n } = useTranslation();
  const [state, setState] = useState<"wait" | "on" | "off">("wait");
  const dark = document.documentElement.classList.contains("dark");
  return (
    <div className="relative flex w-full items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-brand-50 text-5xl text-brand-700" style={{ aspectRatio: "16 / 10" }}>
      {/* Offline, or still on the way: the icon keeps the place. */}
      {state !== "on" && <AppIcon n={icon} />}
      {state !== "off" && <img src={`./whats-new/${id}-${i18n.language.startsWith("he") ? "he" : "en"}-${dark ? "dark" : "light"}.webp`} alt="" width={880} height={550} draggable={false}
        onLoad={() => setState("on")} onError={() => setState("off")} className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${state === "on" ? "" : "opacity-0"}`} />}
    </div>
  );
}

export function WhatsNewDialog({ since, onClose }: { since?: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const releases = since ? releasesSince(since) : RELEASES.slice(0, 2);
  const all = releases.flatMap((r) => r.items.map((x) => ({ ...x, key: `whatsNew.${r.id}.${x.id}` })));
  const pics = all.filter((x) => x.pic), rest = all.filter((x) => !x.pic);
  const total = pics.length + (rest.length ? 1 : 0), [at, setAt] = useState(0), last = at === total - 1, x = pics[at];
  const go = (n: number) => setAt(Math.max(0, Math.min(total - 1, n)));
  const rtl = i18n.dir() === "rtl", from = useRef<[number, number] | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const d = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0; if (d) setAt((n) => Math.max(0, Math.min(total - 1, n + (rtl ? d : -d)))); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [rtl, total]);
  return (
    <Modal onClose={onClose} title={<>{t("whatsNew.title")} <span className="ms-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">{t("whatsNew.version", { v: short(releases[0].version) })}</span></>}>
      <div data-release={releases[0].version} data-step={at + 1} style={{ touchAction: "pan-y" }}
        onTouchStart={(e) => { from.current = [e.touches[0].clientX, e.touches[0].clientY]; }}
        onTouchEnd={(e) => { const f = from.current, p = e.changedTouches[0]; from.current = null; if (!f) return; const dx = p.clientX - f[0]; if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(p.clientY - f[1])) go(at + (dx > 0 === rtl ? 1 : -1)); }}>
        <div className="sr-only" aria-live="polite">{t("whatsNew.step", { n: at + 1, total })}</div>
        {x ? (
          <div key={x.key} className="em-line">
            <Picture id={x.id} icon={x.icon} />
            <div className="pt-4" style={{ minHeight: "9rem" }}>
              <h3 className="text-lg font-bold leading-snug text-slate-900">{t(`${x.key}.title`)}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{t(`${x.key}.body`)}</p>
              {x.to && <a href={x.to} onClick={onClose} className="act">{t("whatsNew.open")}</a>}
            </div>
          </div>
        ) : (
          <div key="rest" className="em-line space-y-3">
            <h3 className="text-lg font-bold text-slate-900">{t("whatsNew.more")}</h3>
            {rest.map((r) => (
              <div key={r.key} className="flex gap-3 rounded-2xl border border-slate-200 p-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-xl text-brand-700"><AppIcon n={r.icon} /></span>
                <div className="min-w-0">
                  <h4 className="font-semibold text-slate-900">{t(`${r.key}.title`)}</h4>
                  <p className="text-sm leading-relaxed text-slate-600">{t(`${r.key}.body`)}</p>
                  {r.to && <a href={r.to} onClick={onClose} className="act">{t("whatsNew.open")}</a>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center" aria-hidden>
          {Array.from({ length: total }, (_, i) => <span key={i} className={`me-1.5 h-2 rounded-full transition-all ${i === at ? "w-6 bg-brand-600" : "w-2 bg-slate-300"}`} />)}
        </div>
        {at > 0 && <Button variant="ghost" onClick={() => go(at - 1)}>{t("common.back")}</Button>}
        <Button onClick={last ? onClose : () => go(at + 1)}>{t(last ? "whatsNew.gotIt" : "whatsNew.next")}</Button>
      </div>
    </Modal>
  );
}

export function WhatsNewOnce({ since, onDone }: { since: string; onDone: () => void }) {
  return releasesSince(since).length ? <WhatsNewDialog since={since} onClose={() => { markSeen(); onDone(); }} /> : null;
}
