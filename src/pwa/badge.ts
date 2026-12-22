/**
 * The number on the app icon (installed app, where the browser supports it): items due today
 * that are not done. On by default; Settings → Reminders turns it off.
 */
import { getKV } from "../db/db";

type BadgeNav = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
export const badgeSupported = () => typeof navigator !== "undefined" && "setAppBadge" in navigator;

export function todayCount(items: { due: number; personal?: { done: boolean } }[], now = new Date()): number {
  const end = new Date(now); end.setHours(23, 59, 59, 999);
  const nowS = now.getTime() / 1000, endS = end.getTime() / 1000;
  return items.filter((i) => i.due >= nowS && i.due <= endS && !i.personal?.done).length;
}

export async function updateBadge(): Promise<void> {
  if (!badgeSupported()) return;
  const nav = navigator as BadgeNav;
  try {
    if (!(await getKV<boolean>("settings.appBadge", true))) { await nav.clearAppBadge?.(); return; }
    const { dueBetween } = await import("../reminders");
    const now = new Date();
    const n = todayCount(await dueBetween(Math.floor(now.getTime() / 1000), Math.floor(now.getTime() / 1000) + 86400), now);
    if (n) await nav.setAppBadge?.(n); else await nav.clearAppBadge?.();
  } catch { /* not allowed here: ignore */ }
}

let started = false;
export function startBadge() {
  if (started || !badgeSupported()) return;
  started = true;
  void updateBadge();
  setInterval(() => void updateBadge(), 15 * 60_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void updateBadge(); });
}
