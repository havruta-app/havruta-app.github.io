/** What a Campus Pack is: the extras for one university. Each pack is a file of its own, loaded only for its students. */
import type { PortalSource } from "../db/db";
import type { IconName } from "../components/ui/AppIcons";

export const CAMPUS_IDS = ["technion", "tau", "huji", "bgu", "haifa"] as const;
export type CampusId = (typeof CAMPUS_IDS)[number];
export interface Text2 { he: string; en: string }

export interface CampusShortcut { id: string; label: Text2; note?: Text2; url: string; icon: IconName }

/** One row of public/campus-packs/<id>/histograms.json (made by tools/campus-sync, see its schema.mjs). */
export type HistogramRow = [semester: string, exam: "final" | "a" | "b" | "c", students: number, passed: number | null, mean: number | null, median: number | null, min: number | null, max: number | null, buckets: number[] | 0];
export interface Histograms { v: 1; id: CampusId; source: { name: string; url: string; license: string }; updatedAt: string; courses: Record<string, HistogramRow[]> }
export const BUCKETS = ["0-49", "50-59", "60-64", "65-69", "70-74", "75-79", "80-84", "85-89", "90-94", "95-100"] as const;

/** A university system outside Moodle that the browser extension can read deadlines from, with the student's own login. */
export interface ExternalPortal { source: PortalSource; label: Text2; hint: Text2; origins: string[]; example: string }

export interface CampusPack {
  institutionId: CampusId;
  displayName: Text2;
  campusShortcuts: CampusShortcut[];
  /** null: no open data for this university yet. */
  histogramLoader: (() => Promise<Histograms | null>) | null;
  externalPortals: ExternalPortal[];
}
export interface CampusManifest { v: 1; packs: Partial<Record<CampusId, { status: "ok" | "stale" | "failed" | "no-source"; lastSuccessAt?: string; courses?: number; lastError?: string }>> }
