import { useTranslation } from "react-i18next";
import { toast } from "../fx";
import { Button } from "../ui";
import { AppIcon } from "../ui/AppIcons";

/** The note as Markdown that pastes well into Notion. */
export function CopyForNotion({ title, body }: { title: string; body: string }) {
  const { t } = useTranslation();
  const copy = async () => { const m = await import("../../utils/notionExport"); toast(t(await m.copyForNotion(title, body) ? "notionOut.copied" : "notionOut.copyFailed")); };
  return <Button variant="subtle" disabled={!body.trim()} onClick={() => void copy()}><AppIcon n="copy" /> {t("notionOut.copy")}</Button>;
}
