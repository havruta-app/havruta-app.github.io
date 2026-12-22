/** Visual identity helpers: a stable color and emoji per course, icons for Moodle activities and files. */
import type { Course } from "../db/db";
import { topicsFor } from "../ads/manifest";

const TOPIC_EMOJI: Record<string, string> = { cs: "💻", math: "📐", engineering: "⚙️", law: "⚖️", business: "📊", social: "🧠", humanities: "📜" };

function hashHue(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function courseLook(c: Pick<Course, "fullname" | "shortname" | "courseHash">) {
  const topic = topicsFor(`${c.fullname} ${c.shortname}`)[0];
  const hue = hashHue(c.courseHash || c.fullname);
  return {
    emoji: (topic && TOPIC_EMOJI[topic]) || "📘",
    hue,
    // Soft, desaturated course colors, with a low-glare version for the dark theme (light-dark follows color-scheme).
    soft: `light-dark(hsl(${hue} 55% 95%), hsl(${hue} 28% 20%))`,
    ring: `light-dark(hsl(${hue} 35% 87%), hsl(${hue} 22% 28%))`,
    strong: `light-dark(hsl(${hue} 40% 32%), hsl(${hue} 45% 76%))`,
    gradient: `linear-gradient(135deg, light-dark(hsl(${hue} 50% 94%), hsl(${hue} 24% 17%)), light-dark(hsl(${(hue + 40) % 360} 55% 97%), hsl(${(hue + 40) % 360} 18% 14%)))`,
  };
}

export function CourseAvatar({ course, size = 44 }: { course: Pick<Course, "fullname" | "shortname" | "courseHash">; size?: number }) {
  const l = courseLook(course);
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-xl shadow-sm ring-1" style={{ width: size, height: size, background: l.soft, fontSize: size * 0.5, ["--tw-ring-color" as string]: l.ring }}>
      {l.emoji}
    </span>
  );
}

/** Moodle module names → an icon and an i18n key under "mod." */
export const MODULE_ICON: Record<string, string> = {
  external: "🧾", "personal-task": "✔️", "personal-meeting": "🤝", "personal-exam": "🖊️", resource: "📄", folder: "📁", url: "🔗", page: "📃", book: "📖", forum: "💬", assign: "📝", quiz: "❓",
  lesson: "🧭", label: "🏷️", choice: "☑️", feedback: "📋", glossary: "🔤", wiki: "📚", workshop: "🛠️",
  lti: "🧩", h5pactivity: "🎯", scorm: "🎓", data: "🗃️", chat: "💭", survey: "📊", zoom: "🎥", bigbluebuttonbn: "🎥", kalvidres: "🎬", groupselect: "👥",
};

export function fileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "📕";
  if (["doc", "docx", "odt", "rtf"].includes(ext)) return "📘";
  if (["ppt", "pptx", "odp", "key"].includes(ext)) return "📙";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "📗";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "🗜️";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "🖼️";
  if (["mp4", "mov", "webm", "mkv", "avi"].includes(ext)) return "🎬";
  if (["mp3", "wav", "m4a", "ogg"].includes(ext)) return "🎧";
  if (["py", "java", "c", "cpp", "js", "ts", "ipynb", "m", "r"].includes(ext)) return "🧑‍💻";
  return "📄";
}

export function greetingKey(d = new Date()) {
  const h = d.getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "noon" : h >= 17 && h < 22 ? "evening" : "night";
}
