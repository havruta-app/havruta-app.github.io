/** Puts together the anonymous debug log (see debugLog.ts for what is never collected). */
import { getProfile } from "../profile";
import { db, getKV } from "../db/db";
import { storagePersisted, isStandalone } from "../pwa/install";
import { recent, scrub } from "./debugLog";

/** Results of the Moodle and network checks run in this session, already free of personal data. */
const checkReports: Record<string, string> = {};
export const rememberCheck = (name: string, report: string) => { checkReports[name] = report; };

export async function buildDebugReport(): Promise<string> {
  const [accounts, courses, groups, posts] = await Promise.all([db.accounts.toArray(), db.courses.toArray(), db.groups.count(), db.posts.count()]);
  const profile = await getProfile();
  const names = [
    ...accounts.map((a) => a.fullname), ...courses.flatMap((c) => [c.fullname, c.shortname]),
    await getKV<string>("settings.displayName", ""), profile.nick ?? "", profile.status ?? "",
  ].filter((n) => n && n.length > 1).sort((a, b) => b.length - a.length);
  const anonymise = (s: string) => names.reduce((acc, n) => acc.split(n).join("[name]"), scrub(s));
  const hours = (t?: number) => (t ? `${Math.round((Date.now() - t) / 3600_000)}h ago` : "never");
  const lines = [
    "Havruta · anonymous debug log",
    `app: ${__APP_VERSION__}`,
    `browser: ${navigator.userAgent.replace(/\(.*?\)/g, "").trim().slice(0, 140)}`,
    `platform: ${/iphone|ipad/i.test(navigator.userAgent) ? "iOS" : /android/i.test(navigator.userAgent) ? "Android" : "desktop"} · installed: ${isStandalone()} · storage persisted: ${await storagePersisted()} · online: ${navigator.onLine}`,
    `language: ${document.documentElement.lang}`,
    "",
    `accounts: ${accounts.length}`,
    ...accounts.map((a, i) => {
      const mine = courses.filter((c) => c.accountId === a.id);
      return `  #${i + 1} ${a.institutionId} @ ${new URL(a.siteUrl).host} · status ${a.status ?? "ok"} · last full sync ${hours(a.lastSyncOk)} · failed parts: ${a.partial?.join(",") || "none"} · courses ${mine.length} (staff ${mine.filter((c) => c.role === "staff").length}, unknown ${mine.filter((c) => !c.role || c.role === "unknown").length})`;
    }),
    "",
    `features: cloud ${(await getKV<string | null>("cloud.active", null)) ?? "none"} · reminders ${(await getKV<boolean>("reminders.enabled", false)) ? "on" : "off"} · groups ${groups} · posts ${posts}`,
    "",
    ...Object.entries(checkReports).flatMap(([k, v]) => [`--- ${k} ---`, anonymise(v), ""]),
    `--- recent warnings (${recent().length}) ---`,
    ...recent().map(anonymise),
  ];
  return lines.join("\n");
}
