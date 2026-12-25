/** Optional parts of the app a student can switch off for a calmer screen (Settings → Courses). Nothing is deleted. */
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "./db/db";

export const MODULES = ["staff", "degree", "free", "miluim", "hours", "reviews"] as const;
export type ModuleId = (typeof MODULES)[number];
const KEY = "modules.off";
export const modulesOff = () => getKV<ModuleId[]>(KEY, []);
export const useModulesOff = () => useLiveQuery(modulesOff, []) ?? [];
export const setModule = (id: ModuleId, on: boolean) => db.transaction("rw", db.kv, async () => {
  const off = (await modulesOff()).filter((x) => x !== id);
  await setKV(KEY, on ? off : [...off, id]);
});
