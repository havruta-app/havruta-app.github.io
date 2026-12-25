import { useTranslation } from "react-i18next";
import { Card } from "./ui";
import { NotesGuides } from "./NotesGuides";
import { FolderLinks } from "./FolderLinks";
import { AppIcon } from "./ui/AppIcons";

/** Settings → "Notes apps": the linked summaries folders, and the setup guides. */
export function NotesAppsCard() {
  const { t } = useTranslation();
  return (
    <Card>
      <h2 className="text-lg font-bold"><AppIcon n="download" /> {t("notesApps.title")}</h2>
      <p className="mt-1 text-sm text-slate-600">{t("notesApps.intro")}</p>
      <p className="mt-1 text-sm text-slate-600">{t("notesApps.notion")}</p>
      <FolderLinks />
      <h3 className="mb-2 mt-4 text-sm font-semibold">{t("notesApps.guides")}</h3>
      <NotesGuides />
      <p className="mt-2 text-[11px] text-slate-500"><AppIcon n="lock" /> {t("myNotes.privacy")}</p>
    </Card>
  );
}
