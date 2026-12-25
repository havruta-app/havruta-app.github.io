/** While a live queue is open and the teacher is on another screen: how many wait, and the way back. */
import { useTranslation } from "react-i18next";
import { openSessions, useLiveSessions } from "../staff/liveSessions";
import type { QueueState } from "../staff/live";
import { AppIcon } from "./ui/AppIcons";

export default function LiveDock() {
  const { t } = useTranslation();
  useLiveSessions();
  const s = openSessions().find((x) => x.type === "queue");
  if (!s) return null;
  const q = s.live!.state as unknown as QueueState;
  return (
    <a href={`#/course/${encodeURIComponent(s.courseId)}?tab=staff&tool=queue`} data-live-dock
      className="fixed bottom-24 start-3 z-30 flex min-h-11 max-w-[70vw] items-center gap-2 rounded-full bg-brand-700 px-4 text-sm font-medium text-white shadow-lg lg:bottom-4">
      <AppIcon n="hand" /> <span className="truncate">{t("live.dock")} · {t("live.waiting", { count: q.list.length })}</span></a>
  );
}
