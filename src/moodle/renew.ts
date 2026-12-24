/**
 * A new Moodle token without asking the student. Moodle ends every token after a time the university sets (12 weeks unless
 * it chose otherwise) and nothing can extend one. The browser extension can ask for the next one with the login the browser
 * already has. No password is kept anywhere: when the university wants the student again, the reconnect card is shown.
 */
import { isDemo } from "../demo/mode";
import { db, getKV, setKV, type Account } from "../db/db";
import { vault } from "../crypto/vault";
import { detectExtension, extensionOutdated, extensionVersion } from "./extension";
import { askNewToken, interactive } from "./extensionBridge";
import { MoodleClient } from "./client";

export const RENEW_VERSION = "0.11.0";
/** By itself, a background login tab is tried only this often for a site that wanted the student last time. */
export const RETRY_MS = 6 * 3600_000;

const running = new Map<string, Promise<string | null>>();
export function renewToken(account: Account): Promise<string | null> {
  let p = running.get(account.id);
  if (!p) running.set(account.id, (p = renew(account).catch(() => null).finally(() => running.delete(account.id))));
  return p;
}

async function renew(account: Account): Promise<string | null> {
  if (isDemo() || account.authMode || !account.tokenRef) return null;
  if (!(await detectExtension()) || extensionOutdated(extensionVersion(), RENEW_VERSION)) return null;
  const key = `renew.failed.${account.id}`;
  const mayOpenTab = interactive() || Date.now() - (await getKV<number>(key, 0)) > RETRY_MS;
  const a = await askNewToken(account.siteUrl, mayOpenTab);
  if (!a.token) {
    if (mayOpenTab && a.error === "NEEDS_LOGIN") await setKV(key, Date.now());
    return null;
  }
  // Someone else may be logged in to this Moodle in the browser: their token must never enter this account.
  const { proxyUrl } = await import("./sync");
  const info = await new MoodleClient({ siteUrl: account.siteUrl, token: a.token, proxyUrl: await proxyUrl() }).siteInfo();
  if (info.userid !== account.userId || !(await db.accounts.get(account.id))) return null;
  await vault.set(account.tokenRef, a.token);
  await db.accounts.update(account.id, { status: "ok" });
  await setKV(key, 0);
  return a.token;
}
