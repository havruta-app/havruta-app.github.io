/** Bringing the student's files from the computer to the phone, through their own cloud. */
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { FILES_ON } from "../cloud/files";

export interface CloudFiles { connected: boolean; on: boolean }
/** Is a cloud connected on this device, and do files go through it? undefined while checking. */
export function useCloudFiles(): CloudFiles | undefined {
  const on = useLiveQuery(() => getKV<boolean>(FILES_ON, false), []), last = useLiveQuery(() => getKV<number>("cloud.lastSync", 0), []);
  const [connected, setConnected] = useState<boolean>();
  useEffect(() => { void import("../cloud").then(async (c) => { const p = await c.activeProvider(); setConnected(!!p && !!(await p.connected())); }).catch(() => setConnected(false)); }, [last]);
  return on === undefined || connected === undefined ? undefined : { connected, on };
}

/** A folder was switched on or off for the phone, or the phone asked for files: turn the copying on, and sync now if no window is needed. */
export async function sendToPhone(on: boolean) {
  if (on) await setKV(FILES_ON, true);
  const c = await import("../cloud"), p = await c.activeProvider();
  if (p && (await p.silentReady())) await c.syncNow(p).catch((e) => console.warn("files sync", e));
}
