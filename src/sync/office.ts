/**
 * A computer other people use too (an office, a lab, a library): it locks by itself after a few minutes without a touch,
 * and keeps no file that isn't open. Chosen for this device in Settings, my devices; works with or without a cloud.
 */
import { vault } from "../crypto/vault";
import { db } from "../db/db";
import { getMeta } from "./device";

const TOUCHED = "havruta.touched", LOCKED = "havruta.locked", EVERY = 10_000;
/** "Lock now": in every open tab. */
export function lockAll() { lockOthers(); vault.lock(); }
/** The other tabs only: they still hold a key that was just replaced. */
export function lockOthers() { try { localStorage.setItem(LOCKED, String(Date.now())); } catch { /* storage is blocked: only this one */ } }
/** Moved, typed or scrolled in any tab: they lock together, so they also stay open together. */
const touched = () => { try { return Number(localStorage.getItem(TOUCHED)) || 0; } catch { return 0; } };

/** Runs while the vault is open. Returns a stop function. */
export function startOffice(o: { now?: () => number; lock?: () => void; every?: number } = {}): () => void {
  const now = o.now ?? Date.now, lock = o.lock ?? (() => vault.lock()); let last = now(), saved = 0, up = true;
  const touch = () => { last = now(); if (last - saved > 5000) { saved = last; try { localStorage.setItem(TOUCHED, String(last)); } catch { /* storage is blocked: each tab on its own */ } } };
  const check = async () => {
    if (!up || !(await getMeta("officeMode", false)) || !up) return;
    if (now() - Math.max(last, Math.min(touched(), now())) >= (await getMeta("lockAfter", 10)) * 60_000) { if (up) lock(); return; }
    await tidy().catch(() => {});
  };
  const seen = () => { if (document.visibilityState === "visible") void check(); }; // a sleeping tab's timers sleep too: checked the moment it is back, before anything counts as a touch
  const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const, first = (e: Event) => { if (now() - last > EVERY * 2) void check().then(() => { if (up && vault.isUnlocked()) touch(); }); else if (e.isTrusted !== false) touch(); };
  for (const e of events) addEventListener(e, first, { passive: true, capture: true });
  document.addEventListener("visibilitychange", seen);
  // Another tab was locked by hand.
  const other = (e: StorageEvent) => { if (e.storageArea === localStorage && e.key === LOCKED && e.newValue) lock(); };
  addEventListener("storage", other);
  touch(); void check(); const id = setInterval(() => void check(), o.every ?? EVERY);
  return () => { up = false; clearInterval(id); removeEventListener("storage", other); for (const e of events) removeEventListener(e, first, { capture: true }); document.removeEventListener("visibilitychange", seen); };
}

/** Files that came from another device and aren't open now: they stay in the cloud, and leave this computer. */
export async function tidy(): Promise<number> {
  if (!(await db.syncRows.where("d").equals("files").count())) return 0;
  const [{ letGo }, { openSession }] = await Promise.all([import("./blobs"), import("../pdf-studio/session")]);
  return letGo(db, (id) => !!openSession(id) || decodeURIComponent(location.hash).includes(id));
}
