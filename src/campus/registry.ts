/** Which pack belongs to whom, and loading it. */
import { isDemo } from "../demo/mode";
import { CAMPUS_IDS, COLLEGE_IDS, COLLEGE_SITES, type CampusId, type CampusPack } from "./types";

const PACKS: Record<(typeof CAMPUS_IDS)[number], () => Promise<{ default: CampusPack }>> = {
  technion: () => import("./packs/technion"), tau: () => import("./packs/tau"), huji: () => import("./packs/huji"),
  bgu: () => import("./packs/bgu"), haifa: () => import("./packs/haifa"),
};
export const isCampus = (x: unknown): x is CampusId => (CAMPUS_IDS as readonly unknown[]).includes(x) || (COLLEGE_IDS as unknown[]).includes(x);
/** "il-technion" → "technion". A Moodle added by its address belongs to the college whose domain it is under (moodle.ruppin.ac.il). Any other → null. */
export function campusOf(institutionId?: string, siteUrl?: string): CampusId | null {
  const id = institutionId?.replace(/^il-/, "");
  if (institutionId?.startsWith("il-") && isCampus(id)) return id;
  const domain = /^https?:\/\/(?:[\w-]+\.)*?([\w-]+)\.ac\.il(?:[:/]|$)/i.exec(siteUrl ?? "")?.[1].toLowerCase();
  return domain ? COLLEGE_IDS.find((c) => COLLEGE_SITES[c] === domain) ?? CAMPUS_IDS.find((c) => c === domain) ?? null : null;
}

const PREVIEW = "havruta.campus.preview";
/** The pack being looked at in demo mode or by the site's owner. For this tab only. */
export function previewCampus(): CampusId | null { try { const x = sessionStorage.getItem(PREVIEW); return isCampus(x) ? x : null; } catch { return null; } }
export function setPreviewCampus(id: CampusId | null) { try { if (id) sessionStorage.setItem(PREVIEW, id); else sessionStorage.removeItem(PREVIEW); } catch { /* private mode */ } }

/** The packs a person sees: those of their own institutions. The demo has one at a time, any of them. */
export function campusesFor(accounts: { institutionId?: string; siteUrl?: string }[], admin = false): CampusId[] {
  if (isDemo()) return [previewCampus() ?? "technion"];
  const p = admin ? previewCampus() : null;
  return p ? [p] : [...new Set(accounts.map((a) => campusOf(a.institutionId, a.siteUrl)).filter((x): x is CampusId => !!x))];
}
export const loadPack = async (id: CampusId): Promise<CampusPack> => (id in PACKS ? (await PACKS[id as keyof typeof PACKS]()).default : (await import("./packs/colleges")).collegePack(id as (typeof COLLEGE_IDS)[number]));
