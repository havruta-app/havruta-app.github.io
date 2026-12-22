import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** Show a long list a page at a time. The page resets when `resetKey` changes (a new filter or course). */
export function usePaged<T>(items: T[], step = 30, resetKey?: unknown) {
  const [n, setN] = useState(step);
  useEffect(() => { setN(step); }, [resetKey, step]);
  return { shown: items.slice(0, n), rest: Math.max(0, items.length - n), more: () => setN((x) => x + step) };
}

export function ShowMore({ rest, onMore }: { rest: number; onMore: () => void }) {
  const { t } = useTranslation();
  if (rest <= 0) return null;
  return (
    <div className="flex justify-center py-2">
      <button type="button" onClick={onMore} className="min-h-10 rounded-full bg-white px-4 text-sm font-medium text-brand-700 shadow-sm ring-1 ring-slate-200 hover:ring-brand-600">
        {t("common.showMore", { count: rest })}
      </button>
    </div>
  );
}
