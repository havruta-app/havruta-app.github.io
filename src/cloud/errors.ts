/**
 * Turns a cloud error (a code we throw, or "Google Drive 403" style text) into a kind the UI can explain
 * with a clear next step. The raw text is never shown to the user.
 */
export type CloudErrorKind =
  | "cancelled" | "popupBlocked" | "folderPermission" | "signedOut" | "permission" | "notFound"
  | "quota" | "rateLimit" | "conflict" | "corrupt" | "newer" | "tooBig" | "offline" | "server" | "dropboxSharing" | "unsupported" | "orgBlocked" | "renew" | "otherAccount" | "unknown";

/** A short machine reason from a failed cloud response ("path/insufficient_space", "storageQuotaExceeded"), never user data. */
export async function errorTag(res: Response): Promise<string> {
  try {
    const j = await res.clone().json();
    const tag = j?.error_summary ?? j?.error?.errors?.[0]?.reason ?? j?.error?.code ?? j?.error?.status ?? "";
    return String(tag).replace(/[^\w./-]/g, "").slice(0, 60);
  } catch { return ""; }
}

/** Microsoft's codes for "this organisation's administrator has to allow the app first" (universities usually don't).
 *  They come together with access_denied, so they are looked for before it. AADSTS65004 is the student saying no. */
export const isOrgBlocked = (text: string) => /AADSTS(65001|90094|90095|500011|50105|53003|700016)\b|admin[ _-]?(consent|approval)|(needs?|requires?) (admin|approval)/i.test(text);

export function cloudErrorKind(e: unknown): CloudErrorKind {
  const name = e instanceof Error || (typeof DOMException !== "undefined" && e instanceof DOMException) ? (e as Error).name : "";
  const m = e instanceof Error ? e.message : String(e ?? "");
  const code = String((e as { errorCode?: string } | null)?.errorCode ?? "");
  if (isOrgBlocked(`${m} ${code}`)) return "orgBlocked";
  if (name === "AbortError" || m === "CANCELLED" || /user_cancelled|access_denied|popup_closed/i.test(`${m} ${code}`)) return "cancelled";
  if (m === "POPUP_BLOCKED" || /popup_failed_to_open|popup_window_error|empty_window_error/i.test(`${m} ${code}`)) return "popupBlocked";
  if (/interaction_in_progress/i.test(`${m} ${code}`)) return "rateLimit";
  if (m === "FOLDER_UNSUPPORTED" || m === "NOT_CONFIGURED" || name === "CloudNotConfigured") return "unsupported";
  if (m === "NO_SHARE") return "permission";
  if (name === "SyntaxError") return "corrupt";
  if (name === "TimeoutError") return "offline";
  if (/insufficient_space|storageQuotaExceeded|quotaExceeded|quotaLimitReached/i.test(m)) return "quota";
  if (/rateLimitExceeded|userRateLimitExceeded|too_many_requests|activityLimitReached/i.test(m)) return "rateLimit";
  if (m === "FOLDER_PERMISSION") return "folderPermission";
  if (m === "DROPBOX_SHARING_SCOPE") return "dropboxSharing";
  if (m === "NOT_SIGNED_IN" || m === "NO_REFRESH_TOKEN" || m === "NO_CLOUD" || m === "GOOGLE_AUTH_FAILED" || /\bauth\b/i.test(m)) return "signedOut";
  if (m === "GOOGLE_EXPIRED") return "renew"; // one click, nothing to disconnect
  if (m === "OTHER_ACCOUNT") return "otherAccount";
  if (m === "CONFLICT") return "conflict";
  if (m === "CORRUPT_BACKUP_FILE" || m === "BACKUP_CORRUPT") return "corrupt";
  if (m === "BACKUP_NEWER") return "newer";
  if (m === "TOO_BIG") return "tooBig";
  if ((typeof navigator !== "undefined" && navigator.onLine === false) || /failed to fetch|networkerror|load failed|network/i.test(m)) return "offline";
  const status = Number(/\b([45]\d\d)\b/.exec(m)?.[1]);
  if (status === 401) return "signedOut";
  if (status === 403) return "permission"; // missing scope or app not allowed
  if (status === 404) return "notFound";
  if (status === 409 && /^Dropbox/.test(m) && !/conflict/i.test(m)) return "unknown"; // Dropbox 409 = endpoint error, real conflicts are caught earlier
  if (status === 409 || status === 412) return "conflict";
  if (status === 429) return "rateLimit";
  if (status === 507 || /quota|insufficient_space|storageQuotaExceeded/i.test(m)) return "quota";
  if (status >= 500) return "server";
  return "unknown";
}
