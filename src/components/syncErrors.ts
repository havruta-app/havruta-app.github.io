import type { TFunction } from "i18next";
import { AuthExpiredError, MoodleError, isAuthError } from "../moodle/client";
import { errMsg } from "./ui";

/** A sentence a student understands, for any error a Moodle sync can throw. */
export function syncErrorText(e: unknown, t: TFunction): string {
  if (e instanceof AuthExpiredError || isAuthError(e)) return t("sync.expired");
  if (e instanceof MoodleError && e.code === "no_extension") return t("session.away");
  if ((e instanceof MoodleError && e.code === "cors") || (typeof navigator !== "undefined" && !navigator.onLine)) return t("sync.offline");
  return t("sync.failed", { msg: errMsg(e) });
}

/** Remembers which site to reconnect, for the connect screen (this tab only, nothing stored). */
export function startReconnect(institutionId: string, siteUrl: string) {
  sessionStorage.setItem("havruta.reconnect", JSON.stringify({ institutionId, siteUrl }));
}

export const hasReconnect = () => !!sessionStorage.getItem("havruta.reconnect");

export function takeReconnect(): { institutionId: string; siteUrl: string } | null {
  const raw = sessionStorage.getItem("havruta.reconnect");
  sessionStorage.removeItem("havruta.reconnect");
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}
