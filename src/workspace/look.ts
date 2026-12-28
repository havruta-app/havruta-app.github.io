/** The name, icon and colour of an address, for tabs and pane headings. Always read live, never stored. */
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { fromUrl, segments } from "../components/hooks";
import type { IconName } from "../components/ui/AppIcons";
import { colorKey, toneOf, type Tone } from "../components/ui/palette";
import { courseName, useCoursePrefs } from "../courses/prefs";
import { db } from "../db/db";
import { whereOf } from "../pdf-studio/open";
import { getState } from "./workspaceStore";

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
  notebooks: { icon: "notebook", label: "nav.notebooks", tone: "mint" },
  notes: { icon: "notebook", label: "nav.notebooks", tone: "mint" },
  focus: { icon: "timer", label: "nav.focus", tone: "slate" },
  news: { icon: "megaphone", label: "nav.news", tone: "rose" },
  guides: { icon: "ruler", label: "nav.guides", tone: "sky" },
  pdf: { icon: "file", label: "pdfst.place", tone: "sky" },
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
  const names = useLiveQuery(async () => ({ courses: new Map((await db.courses.toArray()).map((c) => [c.id, c])), groups: new Map((await db.groups.toArray()).map((g) => [g.id, g.name])), books: new Map((await db.notebooks.toArray()).filter((b) => !b.deleted).map((b) => [b.id, b.title])) }), []);
  const pdfs = getState().tabs.flatMap((x) => { const w = whereOf(x.route); return w?.kind === "file" ? [w.id] : []; });
  const files = useLiveQuery(async () => new Map((await db.myFiles.bulkGet(pdfs)).flatMap((f) => (f ? [[f.id, f.name] as const] : []))), [pdfs.join()]);
  return (route) => {
    const [page = "", id] = segments(route), what = PLACES[page] ?? PLACES[""];
    if (page === "course" && id) {
      const c = names?.courses.get(fromUrl(id));
      return { icon: "book", title: c ? courseName(c, prefs) : t("nav.courses"), tone: c && toneOf(colorKey(c)) };
    }
    if (page === "notebooks" && id) { const c = names?.courses.get(fromUrl(id)); return { icon: "notebook", title: names?.books.get(fromUrl(id)) || (c ? courseName(c, prefs) : t(id === "general" ? "notes.general" : what.label)), tone: (c && toneOf(colorKey(c))) || what.tone }; }
    if (page === "pdf") { const w = whereOf(route), name = w?.kind === "moodle" ? w.name : w && files?.get(w.id); if (name) return { icon: what.icon, title: name.replace(/\.pdf$/i, "") }; }
    return { icon: what.icon, title: (page === "groups" && id && names?.groups.get(id)) || t(what.label) };
  };
}
