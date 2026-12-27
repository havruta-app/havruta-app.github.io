import { describe, expect, it } from "vitest";
import { cloudErrorKind } from "../src/cloud/errors";

describe("cloudErrorKind", () => {
  it("tells an institution's block from a student who changed their mind", () => {
    const ms = (m: string, errorCode: string) => cloudErrorKind(Object.assign(new Error(m), { errorCode }));
    for (const n of [65001, 90094, 90095, 500011]) expect(ms(`access_denied: AADSTS${n}: ...`, "access_denied")).toBe("orgBlocked");
    expect(ms("invalid_grant: needs admin approval", "invalid_grant")).toBe("orgBlocked");
    expect(ms("access_denied: AADSTS65004: The user declined to consent.", "access_denied")).toBe("cancelled");
    expect(ms("user_cancelled: User cancelled the flow.", "user_cancelled")).toBe("cancelled");
  });
  it("maps codes and HTTP statuses to clear kinds", () => {
    const k = (m: string) => cloudErrorKind(new Error(m));
    expect(k("CANCELLED")).toBe("cancelled");
    expect(k("NO_REFRESH_TOKEN")).toBe("signedOut");
    expect(k("Dropbox auth 400")).toBe("signedOut");
    expect(k("Google Drive 401")).toBe("signedOut");
    expect(k("Google Drive 403")).toBe("permission");
    expect(k("Dropbox 409")).toBe("unknown"); // Dropbox real conflicts are detected before this (CONFLICT)
    expect(k("Google Drive 412")).toBe("conflict");
    expect(k("CONFLICT")).toBe("conflict");
    expect(k("Google Drive 429")).toBe("rateLimit");
    expect(k("Dropbox 507")).toBe("quota");
    expect(k("Google Drive 503")).toBe("server");
    expect(k("Failed to fetch")).toBe("offline");
    expect(k("CORRUPT_BACKUP_FILE")).toBe("corrupt");
    expect(k("DROPBOX_SHARING_SCOPE")).toBe("dropboxSharing");
    expect(k("something odd")).toBe("unknown");
    expect(cloudErrorKind(undefined)).toBe("unknown");
    // provider reasons carried in the message
    expect(k("Dropbox 409 path/insufficient_space/..")).toBe("quota");
    expect(k("Dropbox 409 path/not_found/")).toBe("unknown"); // an endpoint error, not a conflict
    expect(k("Google Drive 403 storageQuotaExceeded")).toBe("quota");
    expect(k("Google Drive 403 userRateLimitExceeded")).toBe("rateLimit");
    expect(k("Google Drive 403 insufficientPermissions")).toBe("permission");
    // sign-in flows
    expect(k("popup_failed_to_open")).toBe("popupBlocked");
    expect(k("access_denied")).toBe("cancelled");
    expect(k("GOOGLE_AUTH_FAILED")).toBe("signedOut");
    expect(cloudErrorKind(Object.assign(new Error("x"), { errorCode: "user_cancelled" }))).toBe("cancelled");
    expect(cloudErrorKind(Object.assign(new Error("x"), { errorCode: "popup_window_error" }))).toBe("popupBlocked");
    expect(cloudErrorKind(new DOMException("The user aborted a request.", "AbortError"))).toBe("cancelled");
    expect(cloudErrorKind(new SyntaxError("Unexpected token"))).toBe("corrupt");
    expect(k("FOLDER_UNSUPPORTED")).toBe("unsupported");
    expect(k("NOT_CONFIGURED")).toBe("unsupported");
  });
});
