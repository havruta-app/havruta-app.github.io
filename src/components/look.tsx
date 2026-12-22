/** Visual identity helpers: a stable color and icon per course, icons for Moodle activities and files. */
import type { Course } from "../db/db";
import { topicsFor } from "../ads/manifest";
import { IconBadge, type IconName } from "./ui/AppIcons";
import { toneOf, toneVars } from "./ui/palette";

const TOPIC_ICON: Record<string, IconName> = { cs: "code", math: "ruler", engineering: "pulse", law: "scale", business: "chart", social: "users", humanities: "quote" };

export function courseLook(c: Pick<Course, "fullname" | "shortname" | "courseHash">) {
  const topic = topicsFor(`${c.fullname} ${c.shortname}`)[0];
  const tone = toneOf(c.courseHash || c.fullname);
  return { icon: ((topic && TOPIC_ICON[topic]) || "book") as IconName, tone, vars: toneVars(tone) };
}

export function CourseAvatar({ course, size = 44 }: { course: Pick<Course, "fullname" | "shortname" | "courseHash">; size?: number }) {
  const l = courseLook(course);
  return <IconBadge n={l.icon} tone={l.tone} size={size} />;
}

/** Moodle module names → an icon and an i18n key under "mod." */
export const MODULE_ICON: Record<string, IconName> = {
  external: "file", "personal-task": "check", "personal-meeting": "users", "personal-exam": "pencil", resource: "file", folder: "folder", url: "link", page: "file", book: "book", forum: "chat", assign: "clipboard", quiz: "help",
  lesson: "compass", label: "tag", choice: "checkSquare", feedback: "copy", glossary: "text", wiki: "book", workshop: "tools",
  lti: "puzzle", h5pactivity: "target", scorm: "cap", data: "archive", chat: "chat", survey: "chart", zoom: "video", bigbluebuttonbn: "video", kalvidres: "video", groupselect: "users",
};

export function fileIcon(name: string): IconName {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "file";
  if (["doc", "docx", "odt", "rtf"].includes(ext)) return "book";
  if (["ppt", "pptx", "odp", "key"].includes(ext)) return "file";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "rubric";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "archive";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "image";
  if (["mp4", "mov", "webm", "mkv", "avi"].includes(ext)) return "video";
  if (["mp3", "wav", "m4a", "ogg"].includes(ext)) return "headphones";
  if (["py", "java", "c", "cpp", "js", "ts", "ipynb", "m", "r"].includes(ext)) return "code";
  return "file";
}

export function greetingKey(d = new Date()) {
  const h = d.getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "noon" : h >= 17 && h < 22 ? "evening" : "night";
}
