/**
 * What a staff tool shows, kept while the page is open: moving between tools, or leaving the course and coming back,
 * does not load the class again. In memory only: never on the disk, in backups or on the network, and gone after a
 * refresh or when Havruta is locked.
 */
import { useState } from "react";
import { vault } from "../crypto/vault";

const kept = new Map<string, unknown>();
vault.subscribe(() => { if (!vault.isUnlocked()) kept.clear(); });

export function useRam<T>(key: string, init: T | (() => T)): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => (kept.has(key) ? kept.get(key) as T : init instanceof Function ? init() : init));
  return [v, (x) => { kept.set(key, x); set(x); }];
}
