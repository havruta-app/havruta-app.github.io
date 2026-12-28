/**
 * Where every setting lives: one place each. A fold is a row that opens; its anchor is `set-<id>`, which other screens and
 * help articles link to (components/toSetting.ts, #/settings#set-cloud). Words are for the search box only.
 */
export interface FoldDef { id: string; icon: string; /** Open until the student closes it. */ open?: true; /** Names of what is inside, as they are written there. */ has?: string[] }
export interface CatDef { id: string; icon: string; tone: string; folds: FoldDef[] }

export const CATS: CatDef[] = [
  { id: "general", icon: "user", tone: "sky", folds: [
    { id: "profile", icon: "user", open: true, has: ["settings.displayName", "profile.nick", "profile.status", "profile.share", "profile.photoAdd"] },
    { id: "look", icon: "palette", open: true, has: ["settings.language", "look.theme", "look.density", "greet.weatherSetting"] },
    { id: "app", icon: "phone", has: ["pwa.install", "remind.badge"] },
  ] },
  { id: "moodle", icon: "cap", tone: "amber", folds: [
    { id: "moodle", icon: "building", open: true, has: ["session.settingsTitle"] },
    { id: "courses", icon: "book", has: ["cprefs.settingsTitle"] },
    { id: "modules", icon: "sliders", open: true, has: ["modules.title", "campus.title", "hours.title", "miluim.title"] },
    { id: "checks", icon: "pulse", has: ["diag.title", "net.title", "debug.title"] },
    { id: "outbox", icon: "upload" },
    { id: "advanced", icon: "tools", has: ["settings.relays", "settings.proxy", "room.turnTitle", "settings.ads"] },
  ] },
  { id: "sync", icon: "cloud", tone: "mint", folds: [
    { id: "cloud", icon: "cloud", open: true, has: ["cloud.autoSync", "settings.syncVault", "cloud.files.on", "cloud.disconnect", "settings.restore"] },
    { id: "google", icon: "calendar", has: ["gsync.calendar.title"] },
    { id: "devices", icon: "monitor", open: true, has: ["devices.officeAsk", "devices.lockAfter", "devices.clash.pref", "devices.remove", "devices.lockNow"] },
    { id: "pair", icon: "phone" },
  ] },
  { id: "reminders", icon: "bell", tone: "rose", folds: [
    { id: "reminders", icon: "bell", open: true, has: ["notify.open.title", "notify.calendar.title", "notify.remind.title", "notify.watch.title", "notify.phone.title"] },
    { id: "remindtimes", icon: "clock", has: ["remind.when", "remind.exportAll", "remind.test"] },
    { id: "livecal", icon: "calendar" },
  ] },
  { id: "tools", icon: "sparkles", tone: "violet", folds: [
    { id: "ai", icon: "sparkles", open: true, has: ["settings.provider", "settings.model", "settings.apiKey", "settings.budget"] },
    { id: "notesapps", icon: "download", has: ["notesApps.title", "notesApps.guides"] },
    { id: "learned", icon: "bulb", has: ["learned.title", "cardMemory.goal"] },
  ] },
  { id: "data", icon: "shield", tone: "slate", folds: [
    { id: "recovery", icon: "key", open: true, has: ["devices.code.change", "recovery.title"] },
    { id: "localbackup", icon: "save", has: ["localBackup.download", "localBackup.restore", "localBackup.copies", "settings.export", "settings.import"] },
    { id: "storage", icon: "archive", has: ["storage.clearCache", "storage.clearRag"] },
    { id: "usage", icon: "chart", has: ["usage.toggle"] },
    { id: "data", icon: "alert", open: true, has: ["settings.wipeAll", "devices.leave.title"] },
  ] },
];

const FOLDS = CATS.flatMap((c) => c.folds.map((f) => ({ ...f, cat: c.id })));
/** The fold and the category of an anchor, or of a category's own name (`#/settings?tab=sync`). */
export function placeOf(anchor: string): { cat: string; fold: string } | null { const f = FOLDS.find((x) => `set-${x.id}` === anchor); return f ? { cat: f.cat, fold: f.id } : null; }
/** What an address asks for: `#/settings#set-cloud`, `#/settings?tab=sync`. */
export function askedBy(hash: string): { cat: string; fold?: string } | null {
  const m = /^#\/settings(?:\?([^#]*))?(?:#([\w-]+))?$/.exec(hash); if (!m) return null;
  if (m[2]) return placeOf(m[2]); const tab = new URLSearchParams(m[1] ?? "").get("tab"); return tab && CATS.some((c) => c.id === tab) ? { cat: tab } : tab ? placeOf(`set-${tab}`) : null;
}

export interface Hit { cat: string; fold: string; label: string; /** The fold it is in, when it isn't the fold itself. */ in?: string }
const plain = (s: string) => s.toLowerCase().replace(/[\u0591-\u05c7"'״׳]/g, "").replace(/\s+/g, " ").trim();
/** Folds whose name or words match, and single settings by their own name. */
export function find(q: string, t: (k: string) => string): Hit[] {
  const words = plain(q).split(" ").filter(Boolean); if (!words.length) return [];
  const fits = (s: string) => { const p = plain(s); return words.every((w) => p.includes(w)); }, folds: Hit[] = [], rows: Hit[] = [];
  for (const f of FOLDS) {
    const title = t(`settings.folds.${f.id}.title`), at = { cat: f.cat, fold: f.id };
    const own = (f.has ?? []).map(t).filter((l) => l !== title && fits(l)); for (const label of own) rows.push({ ...at, label, in: title });
    if (fits(title) || (!own.length && fits(`${title} ${t(`settings.folds.${f.id}.desc`)} ${t(`settings.folds.${f.id}.words`)}`))) folds.push({ ...at, label: title });
  }
  return [...folds, ...rows].slice(0, 12);
}
