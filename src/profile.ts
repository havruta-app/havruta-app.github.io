/**
 * The student's own card: photo or drawing, nickname and a status line. Kept on this device, sealed inside cloud backups
 * ("private."), and shown to nobody else unless they switch on showing it in study rooms.
 */
import { getKV, setKV } from "./db/db";
import { isTone, type Tone } from "./components/ui/palette";

export const PROFILE_KEY = "private.profile";
export interface Profile { nick?: string; status?: string; photo?: string; icon?: string; tone?: Tone; /** Show the photo and status to people in the same study room. */ share?: boolean }
/** What travels to people in a study room, directly between browsers. */
export type ProfileCard = Pick<Profile, "status" | "photo" | "icon" | "tone">;

export const STATUS_MAX = 80, PHOTO_MAX = 40_000;
export const PROFILE_ICONS = ["sun", "bulb", "target", "flask", "code", "compass", "medal", "headphones", "book", "quote", "sparkles", "timer"] as const;

/** Cleans a card from anywhere (another browser, an old backup): plain short text, a small JPEG, a known drawing. */
export function cleanCard(x: unknown): ProfileCard | null {
  if (!x || typeof x !== "object") return null;
  const c = x as Record<string, unknown>, out: ProfileCard = {};
  // eslint-disable-next-line no-control-regex
  if (typeof c.status === "string") out.status = c.status.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, STATUS_MAX) || undefined;
  if (typeof c.photo === "string" && c.photo.length <= PHOTO_MAX && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(c.photo)) out.photo = c.photo;
  if ((PROFILE_ICONS as readonly unknown[]).includes(c.icon)) out.icon = c.icon as string;
  if (isTone(c.tone)) out.tone = c.tone;
  return Object.values(out).some(Boolean) ? out : null;
}

const NONE: Profile = {};
export const getProfile = () => getKV<Profile>(PROFILE_KEY, NONE);
export async function setProfile(change: Partial<Profile>) {
  const next = { ...(await getProfile()), ...change };
  for (const k of Object.keys(next) as (keyof Profile)[]) if (!next[k]) delete next[k];
  await setKV(PROFILE_KEY, next);
}

/** A square JPEG from the middle of the picture, small enough to keep everywhere. Redrawing also drops the location a phone writes into photos. */
export async function squarePhoto(file: Blob, size = 192): Promise<string> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
  g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  img.close();
  for (const q of [0.85, 0.7, 0.5, 0.3]) { const url = cv.toDataURL("image/jpeg", q); if (url.length <= PHOTO_MAX) return url; }
  throw new Error("PHOTO");
}
