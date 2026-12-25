/** Reading a group invitation from the address. By itself, because the first screen needs only this. */
import type { Group } from "../db/db";
import { b64 } from "../crypto/vault";

export function parseInvite(hash: string): Group | null {
  const m = hash.match(/join=([^&]+)/);
  if (!m) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(b64.decode(decodeURIComponent(m[1]))));
    if (!j.i || !j.k || !j.c) return null;
    return { id: j.i, name: j.n ?? "Group", courseHash: j.c, key: j.k, createdAt: Date.now(), ...(/^[0-9a-f]{64}$/.test(j.o) ? { owner: j.o } : {}), ...(Number.isInteger(j.t) && j.t > 0 ? { keyAt: j.t } : {}), ...(Number.isInteger(j.p) && j.p > 0 ? { pair: { a: j.p } } : {}) };
  } catch {
    return null;
  }
}
