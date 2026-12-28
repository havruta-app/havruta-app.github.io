import type { IconName } from "../components/ui/AppIcons";
import { newer } from "./seen";

/**
 * What a student would notice, newest first: 3 to 7 per release, never a list of commits. Those with `pic`
 * get a screen of their own, with public/whats-new/<item>-<he|en>-<light|dark>.webp (scripts/whats-new/capture.mjs); the rest share the last one.
 * The words are in he.json and en.json under whatsNew.<id>.<item>. `to` opens the place itself.
 */
export type Release = { version: string; id: string; items: { id: string; icon: IconName; pic?: true; to?: string }[] };
export const RELEASES: Release[] = [
  { version: "2.3.0", id: "v23", items: [
    { id: "sync", icon: "cloud", to: "#/settings#set-cloud" },
    { id: "office", icon: "monitor", to: "#/settings#set-devices" },
    { id: "notebooks", icon: "notebook", to: "#/notebooks" },
    { id: "smart", icon: "bulb", to: "#/calendar?suggest=1" },
    { id: "settings", icon: "sliders", to: "#/settings" },
    { id: "firefox", icon: "puzzle" },
  ] },
  { version: "2.0.0", id: "v2", items: [
    { id: "grades", icon: "chart", pic: true, to: "#/courses" },
    { id: "split", icon: "grid", pic: true },
    { id: "groups", icon: "users", pic: true, to: "#/groups" },
    { id: "degree", icon: "nodes", pic: true, to: "#/degree" },
    { id: "notify", icon: "bell", pic: true, to: "#/settings#set-reminders" },
    { id: "login", icon: "key" },
    { id: "devices", icon: "phone", to: "#/settings#set-cloud" },
  ] },
];

/** The releases to tell about. Someone who comes from before release numbers hears only about the latest. */
export const releasesSince = (seen: string) => (seen === "0" ? RELEASES.slice(0, 1) : RELEASES.filter((r) => newer(r.version, seen)).slice(0, 3));
