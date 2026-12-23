/**
 * Language, light/dark and density live in localStorage, so the first paint is right. For the cloud backup they are
 * copied into one settings row, each with the time it was changed on some device: the latest change reaches the others.
 * A choice made before this existed has time 1, so two devices that already differ stay as they are until one changes.
 */
import { getKV, LOOK_KEY, setKV, type LookRow } from "../db/db";

const FIELDS = { lang: "havruta.lang", theme: "havruta.theme", density: "havruta.density" } as const;
type Field = keyof typeof FIELDS;
const OK: Record<Field, RegExp> = { lang: /^(he|en)$/, theme: /^(light|dark)$/, density: /^compact$/ };
const here = (f: Field) => { try { return localStorage.getItem(FIELDS[f]); } catch { return null; } };

/** Before a sync: note what was changed on this device since the last one. */
export async function captureLook(now = Date.now()): Promise<void> {
  const row = await getKV<LookRow>(LOOK_KEY, {}), next = { ...row };
  for (const f of Object.keys(FIELDS) as Field[]) {
    const v = here(f), was = row[f];
    if (was ? was.v !== v : v !== null) next[f] = { v, at: was ? now : 1 };
  }
  if (JSON.stringify(next) !== JSON.stringify(row)) await setKV(LOOK_KEY, next);
}

/** After a sync: show what another device chose later. */
export async function applySyncedLook(): Promise<void> {
  const row = await getKV<LookRow>(LOOK_KEY, {});
  let theme = false;
  for (const f of Object.keys(FIELDS) as Field[]) {
    const r = row[f];
    if (!r || r.v === here(f) || (r.v !== null && !OK[f].test(r.v))) continue;
    if (f === "lang") { if (r.v) await (await import("../i18n")).setLanguage(r.v); continue; }
    if (r.v === null) localStorage.removeItem(FIELDS[f]); else localStorage.setItem(FIELDS[f], r.v);
    theme = true;
  }
  if (theme) (await import("../theme")).applyLook();
}
