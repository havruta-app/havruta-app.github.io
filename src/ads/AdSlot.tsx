import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { loadCampaigns, pickCampaign, type Campaign } from "./manifest";
import { useOnline } from "../components/hooks";

/**
 * Non-intrusive ad slot: lazy (renders only when scrolled near), labelled, no pop-ups, no autoplay.
 * Collapses to nothing when offline, when no campaign matches, or when ads are turned off for a group.
 * External networks (AdSense / EthicalAds / Carbon) can be plugged in as a sandboxed iframe via `networkSrc`.
 */
export function AdSlot({ context, seed, variant = "card", networkSrc }: { context: string; seed: number; variant?: "card" | "banner"; networkSrc?: string }) {
  const { t, i18n } = useTranslation();
  const online = useOnline();
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [campaign, setCampaign] = useState<Campaign | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    loadCampaigns().then((all) => { if (alive) setCampaign(pickCampaign(all, context, i18n.language, seed)); });
    return () => { alive = false; };
  }, [visible, context, seed, i18n.language]);

  if (!online && campaign?.kind === "sponsored") return null;
  // A house tip that points at the page you are already on says nothing new.
  if (campaign?.kind === "house" && campaign.url?.startsWith("#/") && location.hash.split("?")[0] === campaign.url.split("?")[0]) return null;
  // Tips of our own are for the feed; under every screen they looked like advertising.
  if (variant === "banner" && campaign?.kind === "house") return null;
  if (!visible || (!campaign && !networkSrc)) return <div ref={ref} aria-hidden className="h-px" />;

  const label = campaign?.kind === "house" ? t("ads.tip") : t("ads.sponsored");
  const lang = i18n.language;

  if (networkSrc && online) {
    return (
      <div ref={ref} className="rounded-xl border border-slate-200 bg-white p-2">
        <div className="mb-1 text-[11px] text-slate-500">{t("ads.sponsored")}</div>
        <iframe title={t("ads.sponsored")} src={networkSrc} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" loading="lazy" className="h-24 w-full border-0" referrerPolicy="no-referrer" />
      </div>
    );
  }
  if (!campaign) return null;

  const isExternal = campaign.url.startsWith("http");
  return (
    <div ref={ref} data-ad-slot className={variant === "banner" ? "card rounded-2xl bg-white px-4 py-3 text-sm" : "rounded-xl border border-amber-200 bg-amber-50 p-4"}>
      <div className="flex items-center justify-between gap-2">
        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{label}{campaign.sponsor ? ` · ${campaign.sponsor}` : ""}</span>
      </div>
      <div className="mt-1 font-semibold">{campaign.title[lang] ?? campaign.title.en}</div>
      <p className="text-sm text-slate-600">{campaign.body[lang] ?? campaign.body.en}</p>
      <a href={campaign.url} {...(isExternal ? { target: "_blank", rel: "noopener noreferrer sponsored" } : {})} className="mt-1 inline-block text-sm font-medium text-sky-800 hover:underline">
        {campaign.cta[lang] ?? campaign.cta.en}
      </a>
    </div>
  );
}
