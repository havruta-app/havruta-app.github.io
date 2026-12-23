/** Deadlines from university systems outside Moodle, read by the browser extension and kept as ordinary planner items. */
import { db, getKV, setKV, type Course, type PlannerItem, type PortalSource } from "../db/db";
import { isDemo } from "../demo/mode";
import { codeForms, courseCodeOf } from "../mail/match";
import { extensionOutdated, extensionVersion, requestFileAccess } from "../moodle/extension";
import type { ExternalPortal } from "./types";

export interface PortalItem { externalId: string; title: string; due: number; url?: string }
/** Kept on this device only: the access itself lives in this browser's extension. */
export interface PortalState { pages: string[]; lastSync?: number; count?: number; /** Tasks the student chose not to add. */ skip?: string[] }
export type PortalStates = Partial<Record<PortalSource, PortalState>>;
const KEY = "campus.portals";
export const portalStates = () => getKV<PortalStates>(KEY, {});
export async function savePortal(source: PortalSource, s: PortalState | null) {
  await db.transaction("rw", db.kv, async () => {
    const { [source]: _, ...rest } = await portalStates();
    await setKV(KEY, s ? { ...rest, [source]: s } : rest);
  });
}

export type PortalError = "noExtension" | "oldExtension" | "login" | "permission" | "network" | "empty";
export class PortalFail extends Error { constructor(public code: PortalError) { super(code); } }

/** An address without what could identify the student or a login: session, key and user parameters, and 9-digit (ID) values. */
export function cleanAddress(u: URL): URL {
  for (const [k, v] of [...u.searchParams]) if (/key|token|sess|sid|user|auth|pass|ticket|student|^tz$/i.test(k) || /^\d{9}$/.test(v)) u.searchParams.delete(k);
  u.pathname = u.pathname.replace(/;[^/]*/g, "");
  u.hash = "";
  return u;
}
/** What the student typed, as an address inside this system; null when it is not one. */
export function portalAddress(p: Pick<ExternalPortal, "origins">, text: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
    u.protocol = "https:";
    return p.origins.includes(u.origin) && !u.username && !u.password ? cleanAddress(u).toString() : null;
  } catch { return null; }
}

/** The extension is trusted, the pages it read are not: everything is checked again here. */
export function goodItems(raw: unknown, origins: string[]): PortalItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 500).flatMap((x): PortalItem[] => {
    const i = x as Partial<PortalItem> | null;
    if (typeof i?.externalId !== "string" || typeof i.title !== "string" || !i.title.trim() || typeof i.due !== "number" || !(i.due > 946684800 && i.due < 4102444800)) return [];
    let url: string | undefined;
    try { const u = new URL(i.url ?? ""); if (u.protocol === "https:" && origins.includes(u.origin)) url = u.toString(); } catch { /* no link */ }
    return [{ externalId: i.externalId.slice(0, 300), title: i.title.trim().slice(0, 200), due: Math.round(i.due), url }];
  });
}

function ask(type: string, body: object, timeoutMs = 90_000): Promise<{ items?: unknown; errors?: (string | null)[]; error?: string }> {
  const requestId = crypto.randomUUID();
  return new Promise((ok, no) => {
    const done = () => { clearTimeout(timer); removeEventListener("message", on); };
    const on = (e: MessageEvent) => { if (e.source === window && e.data?.type === "havruta:portal-result" && e.data.requestId === requestId) { done(); ok(e.data); } };
    const timer = setTimeout(() => { done(); no(new PortalFail("network")); }, timeoutMs);
    addEventListener("message", on);
    postMessage({ type, requestId, ...body }, location.origin);
  });
}
export function portalsReady(): "ok" | "noExtension" | "oldExtension" {
  if (isDemo()) return "ok";
  const v = extensionVersion();
  return !v ? "noExtension" : extensionOutdated(v, "0.8.0") ? "oldExtension" : "ok";
}

/** Reads the pages. With `mayAsk`, a missing permission opens the extension's approval page, one site at a time. */
export async function fetchPortal(p: ExternalPortal, pages: string[], mayAsk = false): Promise<{ items: PortalItem[]; /** Some pages were not read. */ missed: PortalError | null }> {
  if (isDemo()) return { items: (await import("./demoPortals")).demoItems(p.source), missed: null };
  const ready = portalsReady();
  if (ready !== "ok") throw new PortalFail(ready);
  let r = await ask("havruta:portal-fetch", { source: p.source, pages });
  if (r.error === "NO_PERMISSION" && mayAsk) {
    for (const origin of new Set(pages.map((x) => new URL(x).origin))) await requestFileAccess(origin, undefined, "portal").catch(() => { throw new PortalFail("permission"); });
    r = await ask("havruta:portal-fetch", { source: p.source, pages });
  }
  if (r.error) throw new PortalFail(r.error === "NO_PERMISSION" || r.error === "NOT_ALLOWED" ? "permission" : "network");
  const items = goodItems(r.items, p.origins);
  const missed = r.errors?.includes("LOGIN") ? "login" : r.errors?.some((e) => e && e !== "PARSE") ? "network" : null;
  if (!items.length) throw new PortalFail(missed ?? "empty");
  return { items, missed };
}
export async function disconnectPortal(source: PortalSource) {
  await savePortal(source, null);
  if (!isDemo() && portalsReady() === "ok") await ask("havruta:portal-disconnect", { source }, 5000).catch(() => {});
}

/** The course this belongs to: the one whose number is in the title or the address. */
export function courseFor(i: PortalItem, courses: Pick<Course, "id" | "courseCode" | "shortname">[]): string | undefined {
  // Tel Aviv writes 0368-2160: digits are joined across a hyphen or a space, in the title only.
  const hay = ` ${i.title} ${i.title.replace(/(\d)[-\s](?=\d)/g, "$1")} ${i.url ?? ""} `;
  const hits = courses.filter((c) => codeForms(courseCodeOf(c)).some((f) => new RegExp(`(^|\\D)${f}(\\D|$)`).test(hay)));
  return hits.length === 1 ? hits[0].id : undefined;
}
export const portalItemId = (source: PortalSource, externalId: string) => `portal:${source}:${externalId}`;

/**
 * Planner rows for what was read. One row per task however often it is read, on every device. What the student changed
 * (done, checklist, notes, course, their own date or title) stays; a task they deleted stays deleted; a date that the
 * university itself changed wins. Tasks that left because of a disconnect (here or on another device) come back while connected.
 */
export function mergePortal(source: PortalSource, items: PortalItem[], had: PlannerItem[], courses: Pick<Course, "id" | "courseCode" | "shortname">[], now = Date.now()): PlannerItem[] {
  const by = new Map(had.map((p) => [p.externalId, p])), seen = new Set(items.map((i) => i.externalId));
  return [...new Map(items.map((i) => [i.externalId, i])).values()].flatMap((i): PlannerItem[] => {
    const id = portalItemId(source, i.externalId), portal = { due: i.due, title: i.title };
    // Same address and same date under another title: renamed at the university, not a new task.
    const old = by.get(i.externalId) ?? had.find((h) => !!i.url && h.url === i.url && h.portal?.due === i.due && !seen.has(h.externalId ?? ""));
    if (!old) return [{ id, source, externalId: i.externalId, title: i.title, due: i.due, url: i.url, courseId: courseFor(i, courses), kind: "homework", checklist: [], status: "todo", portal, updatedAt: now }];
    const back = !!old.deleted && !!old.portal?.off;
    if (old.deleted && !back) return [];
    const was = old.portal ?? { due: old.due, title: old.title }, moved = was.due !== i.due, renamed = was.title !== i.title;
    if (!back && !moved && !renamed && old.url === i.url) return [];
    return [{ ...old, ...(back ? { deleted: undefined } : {}), ...(moved ? { due: i.due, endAt: undefined, allDay: undefined } : {}), ...(renamed ? { title: i.title } : {}), url: i.url, externalId: i.externalId, portal, updatedAt: now }];
  });
}
export async function savePortalItems(source: PortalSource, items: PortalItem[]): Promise<number> {
  return db.transaction("rw", db.plannerItems, db.courses, async () => {
    const rows = mergePortal(source, items, await db.plannerItems.where("id").startsWith(`portal:${source}:`).toArray(), await db.courses.toArray(), Date.now());
    await db.plannerItems.bulkPut(rows);
    return rows.length;
  });
}
/** Saves what a refresh read, without the tasks the student left out. Null when it was disconnected in the meantime. */
export async function applyRefresh(source: PortalSource, { items, missed }: { items: PortalItem[]; missed: PortalError | null }): Promise<number | null> {
  return db.transaction("rw", db.kv, db.plannerItems, db.courses, async () => {
    const s = (await portalStates())[source];
    if (!s) return null;
    const mine = items.filter((i) => !s.skip?.includes(i.externalId)), n = await savePortalItems(source, mine);
    if (!missed) await savePortal(source, { ...s, lastSync: Date.now(), count: mine.length });
    return n;
  });
}
/** Taking a system out also takes out its open tasks. Finished ones stay as history. */
export async function removePortalItems(source: PortalSource) {
  const rows = (await db.plannerItems.where("id").startsWith(`portal:${source}:`).toArray()).filter((p) => !p.deleted && p.status !== "done");
  await db.plannerItems.bulkPut(rows.map((p) => ({ ...p, deleted: true, portal: { ...(p.portal ?? { due: p.due, title: p.title }), off: true }, updatedAt: Date.now() })));
}
