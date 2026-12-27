import { useTranslation } from "react-i18next";
import { BUCKETS } from "./types";

export const W = 300, H = 96;
/** One bar for every range of grades. */
export function Bars({ buckets, label }: { buckets: number[]; label: string }) {
  const { t } = useTranslation();
  const top = Math.max(...buckets, 1), step = W / buckets.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={label} className="block w-full">
      <line x1="0" x2={W} y1={H} y2={H} stroke="var(--color-slate-200)" />
      {buckets.map((n, i) => {
        const h = n ? Math.max(3, (n / top) * (H - 16)) : 0;
        return (
          <g key={BUCKETS[i]}>
            <title>{t("campus.bucket", { range: BUCKETS[i], count: n })}</title>
            <rect x={i * step} y="0" width={step} height={H} fill="transparent" />
            <rect x={i * step + 3} y={H - h} width={step - 6} height={h} rx="3" fill={i < 2 ? "var(--color-slate-400)" : "var(--color-brand-600)"} />
            {n > 0 && <text x={i * step + step / 2} y={H - h - 4} textAnchor="middle" fontSize="9" fill="var(--color-slate-500)">{n}</text>}
            <text x={i * step + step / 2} y={H + 13} textAnchor="middle" fontSize="9" fill="var(--color-slate-500)">{BUCKETS[i].split("-")[0]}</text>
          </g>
        );
      })}
    </svg>
  );
}
