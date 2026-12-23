/** Which pack belongs to whom, and loading it. */
import { isDemo } from "../demo/mode";
import { CAMPUS_IDS, type CampusId, type CampusPack } from "./types";

const PACKS: Record<CampusId, () => Promise<{ default: CampusPack }>> = {
  technion: () => import("./packs/technion"), tau: () => import("./packs/tau"), huji: () => import("./packs/huji"),
  bgu: () => import("./packs/bgu"), haifa: () => import("./packs/haifa"),
};
export const isCampus = (x: unknown): x is CampusId => (CAMPUS_IDS as readonly unknown[]).includes(x);
/** "il-technion" → "technion"; any other institution → null. */
export function campusOf(institutionId?: string): CampusId | null {
  const id = institutionId?.replace(/^il-/, "");
  return institutionId?.startsWith("il-") && isCampus(id) ? id : null;
}

const PREVIEW = "havruta.campus.preview";
/** The pack being looked at in demo mode or by the site's owner. For this tab only. */
export function previewCampus(): CampusId | null { try { const x = sessionStorage.getItem(PREVIEW); return isCampus(x) ? x : null; } catch { return null; } }
export function setPreviewCampus(id: CampusId | null) { try { if (id) sessionStorage.setItem(PREVIEW, id); else sessionStorage.removeItem(PREVIEW); } catch { /* private mode */ } }

/** The packs a person sees: those of their own institutions. The demo has one at a time, any of the five. */
export function campusesFor(institutions: (string | undefined)[], admin = false): CampusId[] {
  if (isDemo()) return [previewCampus() ?? "technion"];
  const p = admin ? previewCampus() : null;
  return p ? [p] : [...new Set(institutions.map(campusOf).filter((x): x is CampusId => !!x))];
}
export const loadPack = async (id: CampusId): Promise<CampusPack> => (await PACKS[id]()).default;
