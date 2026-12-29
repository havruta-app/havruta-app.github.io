/** The same bridge as a dialog, for someone who is already inside (the demo's strip, the end of the tour, the connect form). */
import { useTranslation } from "react-i18next";
import { Modal } from "./Modal";
import Bridge, { linkOnly, phoneIsFine } from "./Bridge";

export default function ToComputer({ onClose, onHere, institution }: { onClose: () => void; onHere?: () => void; institution?: string }) {
  const { t } = useTranslation();
  return <Modal title={t(onHere ? "bridge.titleHere" : !phoneIsFine(institution) && linkOnly(institution) ? "bridge.titleLink" : "bridge.title")} onClose={onClose}><Bridge inDialog institution={institution} onHere={onHere} /></Modal>;
}
