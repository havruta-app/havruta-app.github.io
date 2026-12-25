import type { IconName } from "../components/ui/AppIcons";
import { newer } from "./seen";

/**
 * What a student would notice, newest first: 3 to 6 lines per release, never a list of commits.
 * The words are in he.json and en.json under whatsNew.<id>.<item>. `to` opens the place itself.
 */
export type Release = { version: string; id: string; items: { id: string; icon: IconName; to?: string }[] };
export const RELEASES: Release[] = [
  { version: "2.0.0", id: "v2", items: [
    { id: "degree", icon: "nodes", to: "#/degree" },
    { id: "split", icon: "grid" },
    { id: "notify", icon: "bell", to: "#/settings#set-reminders" },
    { id: "login", icon: "key" },
    { id: "groups", icon: "users", to: "#/groups" },
    { id: "devices", icon: "phone", to: "#/settings#set-cloud" },
  ] },
];

/** The releases to tell about. Someone who comes from before release numbers hears only about the latest. */
export const releasesSince = (seen: string) => (seen === "0" ? RELEASES.slice(0, 1) : RELEASES.filter((r) => newer(r.version, seen)).slice(0, 3));
