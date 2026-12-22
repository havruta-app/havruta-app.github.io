/**
 * Working on one assignment together: a shared checklist, links and "submitted to Moodle ✓".
 * Uses the board cards of kanban.ts (each field merges by itself, newest wins), sent through an encrypted
 * group: an existing study group, or a small room for this assignment only (Group.pair).
 */
import { safeHref } from "../lib/safe";
import { newCard, setField, type KBoard, type KCard } from "./kanban";

export const SUBMITTED = "submitted";
export const partnerKey = (groupId: string, assignId: number | string) => `partner.${groupId}.${assignId}`;

const live = (b: KBoard) => Object.values(b).filter((c) => !c.deleted.v).sort((a, z) => a.order.v - z.order.v || (a.id < z.id ? -1 : 1));
export const tasksOf = (b: KBoard) => live(b).filter((c) => c.id.startsWith("task-"));
export const linksOf = (b: KBoard) => live(b).filter((c) => c.id.startsWith("link-") && !!safeHref(c.link.v));
/** Who handed it in, and when (unix seconds). null = nobody said so yet. */
export function submittedBy(b: KBoard): { name: string; at: number } | null {
  const c = b[SUBMITTED];
  return c && !c.deleted.v && c.col.v === "done" && c.due.v ? { name: c.assignee.v, at: c.due.v } : null;
}
export const newTask = (title: string, by: string, now: number, uid: string = crypto.randomUUID()) => newCard(`task-${uid}`, title, by, now);
export function newLink(raw: string, by: string, now: number, uid: string = crypto.randomUUID()): KCard | null {
  const url = /^[a-z]+:/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
  const safe = safeHref(url);
  if (!safe?.startsWith("https://")) return null;
  const u = new URL(safe);
  if (!u.hostname.includes(".")) return null;
  return { ...newCard(`link-${uid}`, linkName(u.hostname) ?? u.hostname, by, now), link: { v: safe.slice(0, 500), ts: now, by } };
}
export function linkName(host: string): string | undefined {
  return ([[/(^|\.)overleaf\.com$/, "Overleaf"], [/(^|\.)github\.com$/, "GitHub"], [/(^|\.)gitlab\.com$/, "GitLab"], [/^docs\.google\.com$/, "Google Docs"], [/^colab\.research\.google\.com$/, "Colab"], [/^drive\.google\.com$/, "Google Drive"], [/(^|\.)notion\.(so|site)$/, "Notion"]] as [RegExp, string][]).find(([re]) => re.test(host))?.[1];
}
/** Mark (or take back) the hand-in. */
export function markSubmitted(b: KBoard, name: string, by: string, now: number, on = true): KCard {
  let c = b[SUBMITTED] ?? newCard(SUBMITTED, SUBMITTED, by, now);
  c = setField(c, "col", on ? "done" : "todo", by, now);
  c = setField(c, "assignee", on ? name.slice(0, 60) : "", by, now);
  return setField(c, "due", on ? Math.floor(now / 1000) : null, by, now);
}
