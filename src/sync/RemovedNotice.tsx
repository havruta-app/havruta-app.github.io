/** Shown once, over whatever comes up, after this device was removed from another one. In a root of its own: the app has nothing to do with it. */
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { Modal } from "../components/Modal";
import { Button } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { i18nReady } from "../i18n";

function Notice({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal title={<><AppIcon n="shield" /> {t("devices.removed.title")}</>} onClose={onClose}>
      <p data-removed-notice className="text-sm text-slate-700">{t("devices.removed.body")}</p>
      <Button className="w-full" onClick={onClose}>{t("devices.removed.ok")}</Button>
    </Modal>
  );
}
export async function showRemoved() {
  if (localStorage.getItem("havruta.removed") === "wipe") return (await import("../db/wipe")).wipeDevice({ everything: true, removed: true }); // closed in the middle
  await i18nReady; const at = document.body.appendChild(document.createElement("div")), root = createRoot(at);
  root.render(<Notice onClose={() => { localStorage.removeItem("havruta.removed"); root.unmount(); at.remove(); }} />);
}
