import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { detectExtension } from "../moodle/extension";
import { AppIcon } from "./ui/AppIcons";

type Browser = "chrome" | "edge" | "brave" | "firefox";

function guessBrowser(): Browser {
  const ua = navigator.userAgent;
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Edg\//.test(ua)) return "edge";
  if ((navigator as Navigator & { brave?: unknown }).brave) return "brave";
  return "chrome";
}
const PAGE: Record<Browser, string> = {
  chrome: "chrome://extensions", edge: "edge://extensions", brave: "brave://extensions", firefox: "about:debugging#/runtime/this-firefox",
};

/** Small drawings of each step, drawn inline so nothing loads from elsewhere. */
function StepArt({ n }: { n: 1 | 2 | 3 }) {
  return (
    <svg viewBox="0 0 120 72" className="h-16 w-28 shrink-0" aria-hidden>
      <rect x="2" y="4" width="116" height="64" rx="8" className="fill-slate-100 stroke-slate-300" strokeWidth="1.5" />
      <rect x="2" y="4" width="116" height="12" rx="6" className="fill-slate-200" />
      <circle cx="10" cy="10" r="2" className="fill-red-400" /><circle cx="17" cy="10" r="2" className="fill-amber-400" /><circle cx="24" cy="10" r="2" className="fill-emerald-400" />
      {n === 1 && (<>
        <path d="M60 24v22m-9-9 9 9 9-9" className="stroke-brand-600" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="38" y="52" width="44" height="8" rx="3" className="fill-brand-600" />
      </>)}
      {n === 2 && (<>
        <rect x="12" y="24" width="60" height="6" rx="3" className="fill-slate-300" />
        <rect x="12" y="36" width="44" height="6" rx="3" className="fill-slate-300" />
        <rect x="82" y="24" width="26" height="14" rx="7" className="fill-brand-600" />
        <circle cx="101" cy="31" r="5" className="fill-white" />
      </>)}
      {n === 3 && (<>
        <rect x="12" y="24" width="42" height="12" rx="4" className="fill-brand-600" />
        <path d="M70 34h30l4 5v19H70z" className="fill-amber-300 stroke-amber-500" strokeWidth="1.5" />
        <path d="M58 30h8" className="stroke-slate-400" strokeWidth="2" strokeDasharray="2 2" />
      </>)}
    </svg>
  );
}

/** Installing the free extension by hand (no store needed), with a live check that flips to ✅. */
export function ExtensionGuide({ onDetected }: { onDetected?: () => void }) {
  const { t } = useTranslation();
  const [browser, setBrowser] = useState<Browser>(guessBrowser);
  const [found, setFound] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!live || document.hidden) return;
      if (await detectExtension(600)) { if (live) { setFound(true); onDetected?.(); } }
    };
    void check();
    const id = setInterval(() => void check(), 2000);
    const vis = () => void check();
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", vis);
    return () => { live = false; clearInterval(id); document.removeEventListener("visibilitychange", vis); window.removeEventListener("focus", vis); };
  }, [onDetected]);

  if (found) return <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800"><AppIcon n="checkCircle" /> {t("extGuide.found")}</div>;

  const ff = browser === "firefox";
  const zip = ff ? "./havruta-extension-firefox.zip" : "./havruta-extension.zip";
  const steps: { n: 1 | 2 | 3; title: string; body: string; action?: React.ReactNode }[] = [
    { n: 1, title: t("extGuide.s1"), body: ff ? t("extGuide.s1ff") : t("extGuide.s1b"),
      action: <a href={zip} download className="inline-flex min-h-9 items-center rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800"><AppIcon n="download" /> {t("extGuide.download")}</a> },
    { n: 2, title: t("extGuide.s2"), body: ff ? t("extGuide.s2ff") : t("extGuide.s2b"),
      action: (
        <button type="button" className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium [overflow-wrap:anywhere] hover:bg-slate-50"
          onClick={async () => { await navigator.clipboard.writeText(PAGE[browser]).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
          {copied ? <><AppIcon n="check" /> {t("common.copied")}</> : <><AppIcon n="copy" /> <bdi dir="ltr">{PAGE[browser]}</bdi></>}
        </button>
      ) },
    { n: 3, title: ff ? t("extGuide.s3ff") : t("extGuide.s3"), body: ff ? t("extGuide.s3ffb") : t("extGuide.s3b") },
  ];

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-slate-800">{t("extGuide.title")}</p>
        <div role="radiogroup" aria-label={t("extGuide.browser")} className="ms-auto flex gap-1 rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
          {(["chrome", "edge", "brave", "firefox"] as const).map((b) => (
            <button key={b} type="button" role="radio" aria-checked={browser === b} onClick={() => setBrowser(b)}
              className={`rounded-md px-2 py-1 text-xs ${browser === b ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-600"}`}>{t(`extGuide.b.${b}`)}</button>
          ))}
        </div>
      </div>
      <ol className="space-y-2">
        {steps.map((s) => (
          <li key={s.n} className="flex items-center gap-3 rounded-lg bg-white p-2.5 ring-1 ring-slate-200">
            <StepArt n={s.n} />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold"><span className="me-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-[11px] text-white">{s.n}</span>{s.title}</p>
              <p className="text-xs text-slate-600">{s.body}</p>
              {s.action}
            </div>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="flex items-center gap-2 text-xs text-slate-500">
        <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" /> {t("extGuide.waiting")}
      </p>
    </div>
  );
}
