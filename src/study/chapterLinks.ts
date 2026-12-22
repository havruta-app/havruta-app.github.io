/** Times and links of recording chapters. Pure: also used by the guest page, which never opens the database. */
import { safeHref } from "../lib/safe";

/** "24:15", "1:02:03", "[24:15]" or plain minutes ("24") to seconds. null when it is not a time. */
export function parseTime(raw: string): number | null {
  const s = raw.trim().replace(/^\[|\]$/g, "");
  const m = s.match(/^(?:(\d{1,2}):)?(\d{1,3}):([0-5]?\d)$/);
  if (m) return m[1] && Number(m[2]) > 59 ? null : (Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3]);
  return /^\d{1,3}$/.test(s) ? Number(s) * 60 : null;
}
export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}

/** A link that opens the video at that second, for players that support it; null for the rest (the time is copied instead). */
export function jumpUrl(href: string, sec: number): string | null {
  const safe = safeHref(href, { allowHttp: true });
  if (!safe) return null;
  let u: URL;
  try { u = new URL(safe); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, ""), t = Math.max(0, Math.floor(sec));
  if (host === "youtu.be" || (/^(music\.)?youtube(-nocookie)?\.com$/.test(host) && !u.pathname.startsWith("/embed/"))) { u.searchParams.set("t", String(t)); return u.toString(); }
  if (/^youtube(-nocookie)?\.com$/.test(host)) { u.searchParams.set("start", String(t)); return u.toString(); }
  if (/(^|\.)panopto\.(com|eu)$/.test(host) && /\/(Viewer|Embed)\.aspx$/i.test(u.pathname)) { u.searchParams.set("start", String(t)); return u.toString(); }
  if (/(^|\.)vimeo\.com$/.test(host)) { u.hash = `t=${t}s`; return u.toString(); }
  if (/\.(mp4|webm|m4v|mov|mp3|m4a)$/i.test(u.pathname)) { u.hash = `t=${t}`; return u.toString(); }
  return null;
}

const KEEP = /^(v|t|list|id|start|h|tid|entry_?id|partner_?id)$/i;
/** The address as it may be shared: https only, without sign-in tokens or passwords. */
export function publicUrl(href?: string): string | undefined {
  const safe = safeHref(href);
  if (!safe) return undefined;
  try {
    const u = new URL(safe);
    if (u.protocol !== "https:" || u.username || u.password) return undefined;
    // Only the parts that name the video are kept; everything else may be a personal sign-in.
    if (/tokenpluginfile\.php/i.test(u.pathname)) return undefined;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (!KEEP.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch { return undefined; }
}
