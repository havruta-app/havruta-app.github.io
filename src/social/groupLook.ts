/**
 * A soft colour and icon for each study group, chosen when it is created.
 * Kept on this device (and in the backup); never sent with the group, so members may pick their own.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { toneVars, type Tone } from "../components/ui/palette";

const of = (id: Tone) => { const v = toneVars(id) as Record<string, string>; return { id, bg: v["--course-bg"], ring: v["--course-border"], ink: v["--course-text"] }; };
// The order is stored with the group: keep it.
export const GROUP_COLORS = (["sky", "mint", "amber", "violet", "rose", "teal"] as const).map(of);
export const GROUP_ICONS = ["users", "book", "bulb", "flask", "monitor", "ruler", "target", "coffee"] as const;

export interface GroupLook { color: number; icon: number }
const KEY = "groups.looks";

/** A stable default from the group id, so a group joined by link still gets a colour. */
export function defaultLook(id: string): GroupLook {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { color: h % GROUP_COLORS.length, icon: 0 };
}

export function lookOf(id: string, all: Record<string, GroupLook> | undefined) {
  const l = all?.[id] ?? defaultLook(id);
  return { color: GROUP_COLORS[l.color % GROUP_COLORS.length], icon: GROUP_ICONS[l.icon % GROUP_ICONS.length] };
}

export const useGroupLooks = () => useLiveQuery(() => getKV<Record<string, GroupLook>>(KEY, {}), []) ?? {};

export async function setGroupLook(id: string, look: GroupLook) {
  const all = await getKV<Record<string, GroupLook>>(KEY, {});
  await setKV(KEY, { ...all, [id]: look });
}
