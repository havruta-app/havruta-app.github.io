/** The same bridge as a dialog, for someone who is already inside (the demo's strip, the end of the tour, the connect form). */
import { useTranslation } from "react-i18next";
import { Modal } from "./Modal";
import Bridge from "./Bridge";

export default function ToComputer({ onClose, onHere }: { onClose: () => void; onHere?: () => void }) {
  const { t } = useTranslation();
  return <Modal title={t("bridge.title")} onClose={onClose}><Bridge inDialog onHere={onHere} /></Modal>;
}
