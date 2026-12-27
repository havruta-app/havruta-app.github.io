/**
 * "This is a recording": the student marks one link, and from then on every link to the same site counts as a
 * recording, in all courses and on all devices. On sites that hold everything (Drive, the Moodle itself) only that link does.
 */
import { liveQuery } from "dexie";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { learn } from "../algorithms/feedback";
import { linkOf, setLearned, type Learned, type ModuleLike } from "./recordings";

const KEY = "recordings.learned";
const GENERAL = /(^|\.)(google\.com|sharepoint\.com|onedrive\.live\.com|1drv\.ms|dropbox\.com|github\.com|microsoft\.com|office\.com|bit\.ly|tinyurl\.com|wikipedia\.org|facebook\.com|whatsapp\.com)$/i;
const get = () => getKV<Learned>(KEY, { hosts: [], links: [] });
liveQuery(get).subscribe({ next: setLearned, error: () => {} });
export const useLearned = () => useLiveQuery(async () => { const l = await get(); setLearned(l); return l; }, []);

/** What marking this link will teach: a whole site, or only the link. */
export function lessonOf(m: ModuleLike, moodleHosts: string[]): { host?: string; link: string } | null {
  const link = linkOf(m);
  if (!link) return null;
  const host = new URL(link).hostname.toLowerCase();
  return { link, host: GENERAL.test(host) || moodleHosts.includes(host) ? undefined : host };
}
const moodleHosts = async () => (await db.accounts.toArray()).flatMap((a) => { try { return [new URL(a.siteUrl).hostname.toLowerCase()]; } catch { return []; } });

export async function markRecording(m: ModuleLike, on = true): Promise<{ host?: string } | null> {
  const l = lessonOf(m, await moodleHosts());
  if (!l) return null;
  await db.transaction("rw", db.kv, async () => {
    const cur = await get(), next = { hosts: cur.hosts.filter((h) => h !== l.host), links: cur.links.filter((x) => x !== l.link), not: (cur.not ?? []).filter((x) => !on || (x !== m.url && x !== l.link)) };
    if (on) { if (l.host) next.hosts.push(l.host); else next.links.push(l.link); }
    await setKV(KEY, { hosts: next.hosts.slice(-100), links: next.links.slice(-500), not: next.not });
  });
  void learn({ task: "recording", text: m.name, said: on ? "no" : "yes", want: on ? "yes" : "no" });
  setLearned(await get());
  return { host: l.host };
}

/** "This is not a recording", and back. */
export async function markNotRecording(r: { name: string; href: string }, on = true) {
  const cur = await get(), not = (cur.not ?? []).filter((x) => x !== r.href);
  await setKV(KEY, { ...cur, not: (on ? [...not, r.href] : not).slice(-500) });
  setLearned(await get());
  if (on) void learn({ task: "recording", text: r.name, said: "yes", want: "no" });
}
