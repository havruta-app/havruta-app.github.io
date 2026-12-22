import { useTranslation } from "react-i18next";
import { AppIcon } from "./ui/AppIcons";

export function RoleBadge({ role, names }: { role?: "staff" | "student" | "unknown"; names?: string[] }) {
  const { t } = useTranslation();
  if (!role || role === "unknown") return null;
  const title = names?.length ? names.join(", ") : undefined;
  return role === "staff"
    ? <span title={title} className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800"><AppIcon n="cap" /> {t("roles.staff")}</span>
    : <span title={title} className="shrink-0 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">{t("roles.student")}</span>;
}
