/**
 * Once a day, what this device has set up, as plain kinds (never names or numbers that point to a person):
 * which institutions are connected, roughly how many courses and groups, cloud and AI providers, mail,
 * language, and whether Havruta runs as an installed app.
 */
import { db, getKV } from "./db/db";
import { vault } from "./crypto/vault";
import { trackSetup } from "./usage";
import { getLlmSettings, keyName } from "./llm/client";

const bucket = (n: number) => (n === 0 ? "0" : n <= 3 ? "1-3" : n <= 8 ? "4-8" : "9-plus");

export async function setupItems(): Promise<string[]> {
  const items: string[] = ["active"];
  const accounts = await db.accounts.toArray();
  for (const id of new Set(accounts.map((a) => (/^[a-z0-9-]{1,40}$/.test(a.institutionId) && !a.institutionId.startsWith("custom") ? a.institutionId : "custom")))) items.push(`inst/${id}`);
  const courses = await db.courses.toArray();
  items.push(`courses/${bucket(courses.filter((c) => c.accountId !== "local").length)}`);
  if (courses.some((c) => c.role === "staff")) items.push("staff");
  if (courses.some((c) => c.accountId === "local")) items.push("personal-courses");
  items.push(`groups/${bucket(await db.groups.count())}`);
  const cloud = await getKV<string | null>("cloud.active", null);
  if (cloud && /^[a-z]{2,12}$/.test(cloud)) items.push(`cloud/${cloud}`);
  try { const s = await getLlmSettings(); if (await vault.get(keyName(s.provider))) items.push(`ai/${s.provider}`); } catch { /* locked */ }
  if (localStorage.getItem("havruta.mail.account")) items.push("mail");
  items.push(`lang/${(localStorage.getItem("havruta.lang") ?? "he").slice(0, 2)}`);
  if (matchMedia?.("(display-mode: standalone)").matches) items.push("installed-app");
  return items;
}

export async function reportSetup(): Promise<number> { return trackSetup(await setupItems()); }
