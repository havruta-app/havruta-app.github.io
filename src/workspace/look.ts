/** The name, icon and colour of an address, for tabs and pane headings. Always read live, never stored. */
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { fromUrl, segments } from "../components/hooks";
import type { IconName } from "../components/ui/AppIcons";
import { colorKey, toneOf, type Tone } from "../components/ui/palette";
import { courseName, useCoursePrefs } from "../courses/prefs";
import { db } from "../db/db";

export interface RouteLook { title: string; icon: IconName | (string & {}); tone?: Tone }
export const PLACES: Record<string, { icon: string; label: string; tone: Tone }> = {
  "": { icon: "sun", label: "nav.dashboard", tone: "amber" },
  courses: { icon: "book", label: "nav.courses", tone: "sky" },
  calendar: { icon: "calendar", label: "nav.calendar", tone: "violet" },
  schedule: { icon: "grid", label: "nav.schedule", tone: "mint" },
  grades: { icon: "chart", label: "nav.grades", tone: "amber" },
  recordings: { icon: "video", label: "nav.recordings", tone: "rose" },
  groups: { icon: "users", label: "nav.groups", tone: "teal" },
  mail: { icon: "mail", label: "nav.mail", tone: "sky" },
  campus: { icon: "building", label: "nav.campus", tone: "teal" },
  cards: { icon: "layers", label: "nav.cards", tone: "violet" },
  notes: { icon: "notebook", label: "nav.notes", tone: "mint" },
  focus: { icon: "timer", label: "nav.focus", tone: "slate" },
  news: { icon: "megaphone", label: "nav.news", tone: "rose" },
  guides: { icon: "ruler", label: "nav.guides", tone: "sky" },
  settings: { icon: "gear", label: "nav.settings", tone: "slate" },
  hours: { icon: "heart", label: "nav.hours", tone: "rose" },
  admin: { icon: "shield", label: "nav.admin", tone: "slate" },
  messages: { icon: "megaphone", label: "forums.allTitle", tone: "violet" },
  free: { icon: "clock", label: "free.title", tone: "mint" },
  miluim: { icon: "medal", label: "miluim.title", tone: "slate" },
  connect: { icon: "building", label: "palette.act.connect", tone: "sky" },
  new: { icon: "plus", label: "workspace.newTab", tone: "slate" },
};

export function useLooks(): (route: string) => RouteLook {
  const { t } = useTranslation(), prefs = useCoursePrefs();
  const names = useLiveQuery(async () => ({ courses: new Map((await db.courses.toArray()).map((c) => [c.id, c])), groups: new Map((await db.groups.toArray()).map((g) => [g.id, g.name])) }), []);
  return (route) => {
    const [page = "", id] = segments(route), what = PLACES[page] ?? PLACES[""];
    if (page === "course" && id) {
      const c = names?.courses.get(fromUrl(id));
      return { icon: "book", title: c ? courseName(c, prefs) : t("nav.courses"), tone: c && toneOf(colorKey(c)) };
    }
    return { icon: what.icon, title: (page === "groups" && id && names?.groups.get(id)) || t(what.label) };
  };
}
