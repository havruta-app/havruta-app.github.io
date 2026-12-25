/**
 * Havruta's own icon set: one outline style (24px grid, 1.75 stroke), drawn as single SVG paths.
 * - `<AppIcon n="calendar" />` sits in a line of text, takes its color and scales with the font size.
 * - `<IconBadge n="calendar" tone="sky" />` puts it in a softly tinted square.
 * The icons the first screen needs are here; the rest (moreIcons.ts) load right after it.
 * A name that isn't an icon is shown as is: groups let people pick a real emoji of their own.
 */
import { useEffect, useState } from "react";
import type { MoreIcon } from "./moreIcons";
import { toneVars, type Tone } from "./palette";

const P = {
  home: "M5.3 3.5h3.4a1.8 1.8 0 0 1 1.8 1.8v5.4a1.8 1.8 0 0 1-1.8 1.8h-3.4a1.8 1.8 0 0 1-1.8-1.8v-5.4a1.8 1.8 0 0 1 1.8-1.8zM15.3 3.5h3.4a1.8 1.8 0 0 1 1.8 1.8v1.4a1.8 1.8 0 0 1-1.8 1.8h-3.4a1.8 1.8 0 0 1-1.8-1.8v-1.4a1.8 1.8 0 0 1 1.8-1.8zM15.3 11.5h3.4a1.8 1.8 0 0 1 1.8 1.8v5.4a1.8 1.8 0 0 1-1.8 1.8h-3.4a1.8 1.8 0 0 1-1.8-1.8v-5.4a1.8 1.8 0 0 1 1.8-1.8zM5.3 15.5h3.4a1.8 1.8 0 0 1 1.8 1.8v1.4a1.8 1.8 0 0 1-1.8 1.8h-3.4a1.8 1.8 0 0 1-1.8-1.8v-1.4a1.8 1.8 0 0 1 1.8-1.8z",
  book: "M12 6.5C9.8 5 6.8 4.5 3 5v13.5c3.8-.5 6.8 0 9 1.5 2.2-1.5 5.2-2 9-1.5V5c-3.8-.5-6.8 0-9 1.5zM12 6.5V20",
  calendar: "M6 5h12a2.5 2.5 0 0 1 2.5 2.5v10.5a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5v-10.5a2.5 2.5 0 0 1 2.5-2.5zM3.5 10h17M8 3v4M16 3v4",
  grid: "M6 4h12a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5v-11a2.5 2.5 0 0 1 2.5-2.5zM3.5 9.3h17M9.2 9.3V20M14.8 9.3V20M3.5 14.7h17",
  video: "M5.8 4.5h12.4a2.8 2.8 0 0 1 2.8 2.8v9.4a2.8 2.8 0 0 1-2.8 2.8h-12.4a2.8 2.8 0 0 1-2.8-2.8v-9.4a2.8 2.8 0 0 1 2.8-2.8zM10 9v6l5-3z",
  chart: "M4 20.5h16M7 16.5v-4M12 16.5v-10M17 16.5V10",
  clock: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3.3 2",
  timer: "M4.5 13.5a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0M12 9.8v3.7l2.3 1.5M10 2.8h4M18.3 6.2l1.2-1.2",
  users: "M5.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M2.5 20c0-3.3 2.8-5.5 6.5-5.5s6.5 2.2 6.5 5.5M15.8 4.8a3.5 3.5 0 0 1 0 6.4M18.3 14.8c2 .9 3.2 2.7 3.2 5.2",
  mail: "M5.5 5h13a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-13a2.5 2.5 0 0 1-2.5-2.5v-9a2.5 2.5 0 0 1 2.5-2.5zM3.8 7.3l8.2 6 8.2-6",
  layers: "M12 3l9 5-9 5-9-5zM3.5 12.3L12 17l8.5-4.7M3.5 16.3L12 21l8.5-4.7",
  notebook: "M7.2 3h9.6a2.2 2.2 0 0 1 2.2 2.2v13.6a2.2 2.2 0 0 1-2.2 2.2h-9.6a2.2 2.2 0 0 1-2.2-2.2v-13.6a2.2 2.2 0 0 1 2.2-2.2zM9 3v18M12.5 8H16M12.5 12H16",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  checkCircle: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M8 12.3l2.8 2.8L16 9.5",
  x: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  plus: "M12 5v14M5 12h14",
  lock: "M7.3 11h9.4a2.3 2.3 0 0 1 2.3 2.3v4.9a2.3 2.3 0 0 1-2.3 2.3h-9.4a2.3 2.3 0 0 1-2.3-2.3v-4.9a2.3 2.3 0 0 1 2.3-2.3zM8 11V8a4 4 0 0 1 8 0v3M12 15v1.5",
  cap: "M12 5L2 9.7l10 4.7 10-4.7zM6 11.8V16c1.5 1.7 3.5 2.5 6 2.5s4.5-.8 6-2.5v-4.2M22 9.7V15",
  sparkles: "M10.5 4l1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2L3.5 11l5.2-1.8zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z",
  chat: "M21 11.5c0 4.4-4 8-9 8-1.3 0-2.6-.2-3.7-.7L3.5 20l1.4-3.7A7.3 7.3 0 0 1 3 11.5c0-4.4 4-8 9-8s9 3.6 9 8z",
  megaphone: "M4 10v4a1 1 0 0 0 1 1h3.5L17 19.5v-15L8.5 9H5a1 1 0 0 0-1 1zM8.5 15l1 5H12M20 10v4",
  alert: "M10.3 4.8L2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.8a2 2 0 0 0-3.4 0zM12 9.5v4.5M12 17v.1",
  search: "M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M16.2 16.2L21 21",
  refresh: "M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4.5V9h4.5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 19.5V15h-4.5",
  sliders: "M12.7 7a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0M6.7 17a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0M4 7h8.7M17.3 7H20M4 17h2.7M11.3 17H20",
  sun: "M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4",
  globe: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9z",
  gear: "M10.4 5.2L10.6 2.7L13.4 2.7L13.6 5.2L15.7 6L17.6 4.4L19.6 6.4L18 8.3L18.8 10.4L21.3 10.6L21.3 13.4L18.8 13.6L18 15.7L19.6 17.6L17.6 19.6L15.7 18L13.6 18.8L13.4 21.3L10.6 21.3L10.4 18.8L8.3 18L6.4 19.6L4.4 17.6L6 15.7L5.2 13.6L2.7 13.4L2.7 10.6L5.2 10.4L6 8.3L4.4 6.4L6.4 4.4L8.3 6zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  menu: "M4 7h16M4 12h16M4 17h16",
  chevron: "M6 9.5l6 6 6-6",
  play: "M7.5 5v14l11.5-7z",
  pause: "M8.5 5.5v13M15.5 5.5v13",
  eyeOff: "M4 4l16 16M9.5 5.8c.8-.2 1.6-.3 2.5-.3 6 0 9.5 6.5 9.5 6.5s-1 1.9-2.9 3.6M6 7.5C3.7 9.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.8-.4 4-1M10 10a2.9 2.9 0 0 0 4 4",
  clipboard: "M7.3 4.5h9.4a2.3 2.3 0 0 1 2.3 2.3v11.9a2.3 2.3 0 0 1-2.3 2.3h-9.4a2.3 2.3 0 0 1-2.3-2.3v-11.9a2.3 2.3 0 0 1 2.3-2.3zM9 3h6v3.5H9zM9 11.5h6M9 15.5h4",
};
export type IconName = keyof typeof P | MoreIcon;

const paths: Record<string, string> = P;
// These point somewhere, so they flip in Hebrew.
const MIRROR = /^(reply|forward|send|logout|external|fast|write|next|prev)$/;
let loading: Promise<void> | undefined;
/** Fetch the second set (also called when the browser is idle after start, so it is normally there already). */
export const loadIcons = () => (loading ??= import("./moreIcons").then((m) => void Object.assign(paths, m.more)).catch(() => { loading = undefined; }));

export function AppIcon({ n, className = "" }: { n: IconName | (string & {}); className?: string }) {
  const [, tick] = useState(0);
  const d = paths[n], text = !d && !/^[a-z]/i.test(n);
  useEffect(() => { if (!d && !text) void loadIcons().then(() => tick(1)); }, [d, text]);
  if (text) return <>{n}</>;
  return <svg width="1.2em" height="1.2em" className={`ic ${MIRROR.test(n) ? "rtl:-scale-x-100 " : ""}${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={d} /></svg>;
}

export function IconBadge({ n, tone = "slate", className = "", size = 32 }: { n: IconName | (string & {}); tone?: Tone; className?: string; size?: number }) {
  return <span aria-hidden className={`ib ${className}`} style={{ ...toneVars(tone), width: size, height: size, fontSize: size * 0.5 }}><AppIcon n={n} /></span>;
}

/** Verified teaching staff: a graduation cap with a check seal. */
export const StaffSeal = ({ label }: { label?: string }) => <span role="img" aria-label={label} aria-hidden={label ? undefined : true} className="inline-flex items-center gap-0.5 align-[-0.2em]"><AppIcon n="cap" /><AppIcon n="checkCircle" className="!h-[.95em] !w-[.95em]" /></span>;
