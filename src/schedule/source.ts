/**
 * Where timetable data comes from. Havruta keeps its own weekly copy of every source on this repo's "data"
 * branch (.github/workflows/schedule-data.yml), so the timetable keeps working if an upstream project
 * moves, goes private or is deleted. When GitHub's file address is blocked or down (it limits busy networks, such as a
 * campus), the same files come from jsDelivr, a public mirror of GitHub. The original project is the last fallback.
 */
import { within } from "../util/timeout";

export const OURS = "https://raw.githubusercontent.com/havruta-app/havruta-app.github.io/data";

const MIRROR = "https://cdn.jsdelivr.net/gh/havruta-app/havruta-app.github.io@data";

/** The first address that answers with JSON. */
export async function fetchJson(urls: string | string[]): Promise<unknown> {
  let last: unknown = new Error("no address");
  for (const u of (Array.isArray(urls) ? urls : [urls]).flatMap((x) => (x.startsWith(OURS) ? [x, MIRROR + x.slice(OURS.length)] : [x]))) {
    try {
      const res = await fetch(u, { cache: "no-cache", signal: within(45_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { last = e; }
  }
  throw last;
}
