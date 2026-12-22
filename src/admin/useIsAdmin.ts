/**
 * Whether this device belongs to the project owner: its vault holds the admin key (saved with
 * "remember on this device" in #/admin) and that key matches ADMIN_PUBKEY. Only the public key is in
 * the bundle, so other users can never turn admin views on.
 */
import { useEffect, useState } from "react";
import { ADMIN_PUBKEY, ownerEnabled } from "../config/owner";
import { vault } from "../crypto/vault";

export async function isOwnerDevice(): Promise<boolean> {
  if (!ownerEnabled()) return false;
  try {
    const hex = await vault.get("admin-nostr-sk");
    if (!hex) return false;
    const { getPublicKey } = await import("nostr-tools");
    const bytes = Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
    return bytes.length === 32 && getPublicKey(bytes) === (ADMIN_PUBKEY as string);
  } catch { return false; }
}

export function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => { let live = true; void isOwnerDevice().then((v) => live && setAdmin(v)); return () => { live = false; }; }, []);
  return admin;
}
