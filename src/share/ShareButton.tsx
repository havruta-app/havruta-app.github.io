import { Suspense, lazy, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui";
import type { SharedItem } from "./payload";
import { AppIcon } from "../components/ui/AppIcons";

const ShareDialog = lazy(() => import("./ShareDialog"));

/** "Share" for a study item. The item is built only when the button is pressed. */
export function ShareButton({ build, disabled, variant = "subtle", label }: { build: () => SharedItem | null | Promise<SharedItem | null>; disabled?: boolean; variant?: "primary" | "subtle" | "ghost"; label?: string }) {
  const { t } = useTranslation();
  const [item, setItem] = useState<SharedItem | null>(null);
  return (
    <>
      <Button variant={variant} disabled={disabled} onClick={async () => { const i = await build(); if (i) setItem(i); }}><AppIcon n="upload" /> {label ?? t("shareItem.button")}</Button>
      {item && <Suspense fallback={null}><ShareDialog item={item} onClose={() => setItem(null)} /></Suspense>}
    </>
  );
}
