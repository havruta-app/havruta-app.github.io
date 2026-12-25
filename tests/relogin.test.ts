import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS file of the extension
import * as R from "../extension/relogin.js";

const site = "https://mw26.haifa.ac.il", req = { siteUrl: site, passport: "77" };
describe("a Moodle that gives the key only right after a login", () => {
  it("tries the university's login, then a logout, and then stops", () => {
    const can = { sso: true, logout: true };
    expect(R.nextStep(req, "blocked", can)).toBe("sso");
    expect(R.nextStep({ step: "sso" }, "blocked", can)).toBe("logout");
    expect(R.nextStep({ step: "sso" }, "home", can)).toBe("logout");
    expect(R.nextStep({ step: "logout" }, "out")).toBe("launch");
    expect(R.nextStep({ step: "logout" }, "home")).toBe("launch");
    expect(R.nextStep({ step: "logout" }, "out", { sso: true })).toBe("sso");
    expect(R.nextStep({ step: "last" }, "home", can)).toBe("launch"); // the new login ended on the home page: once more
    expect(R.nextStep({ step: "last", homed: true }, "blocked", can)).toBe("fail");
    expect(R.nextStep({ step: "last" }, "blocked", can)).toBe("fail");
    expect(R.nextStep({ step: "last", homed: true }, "home", can)).toBe("fail");
  });
  it("without a known university login goes straight to the logout, and without either says so", () => {
    expect(R.nextStep(req, "blocked", { logout: true })).toBe("logout");
    expect(R.nextStep(req, "blocked")).toBe("fail");
  });
  it("not logged in: opens the login, and gives up when even a new login gets an error", () => {
    // Haifa's real answer to someone logged out is the same error page, without a logout link.
    expect(R.nextStep(req, "blocked", { sso: true })).toBe("sso");
    const out = { step: "sso", out: true };
    expect(R.nextStep(out, "home", { logout: true })).toBe("launch");
    expect(R.nextStep({ ...out, homed: true }, "home", { logout: true })).toBe("fail");
    expect(R.nextStep(out, "blocked", { sso: true, logout: true })).toBe("fail");
  });
  it("a login that ended on the home page asks for the key once more, and does not log out for nothing", () => {
    expect(R.nextStep(req, "home", { logout: true })).toBe("launch");
    expect(R.nextStep({ homed: true }, "blocked", { sso: true, logout: true })).toBe("fail");
  });
  it("comes back to the app login, only inside the same site", () => {
    const u = new URL(R.ssoBack(req, "/auth/saml2/login.php?passive=off&wants="));
    expect(u.origin + u.pathname).toBe(`${site}/auth/saml2/login.php`); expect(u.searchParams.get("wants")).toBe(R.launchUrl(req));
    for (const bad of [null, "", "/my/", "//evil.test/auth/saml2/login.php", "/auth/oauth2/login.php?id=1", "@evil.test/auth/saml2/x"]) expect(R.ssoBack(req, bad)).toBeNull();
    expect(R.logoutUrl(site, `${site}/login/logout.php?sesskey=Ab1`)).toBe(`${site}/login/logout.php?sesskey=Ab1`);
    for (const bad of ["", `${site}/login/logout.php`, "https://evil.test/login/logout.php?sesskey=a", `${site}/x/login/logout.php?sesskey=a`]) expect(R.logoutUrl(site, bad)).toBeNull();
    expect([`${site}/my/`, `${site}/`, `${site}/admin/tool/mobile/launch.php?x=1`, `${site}/login/index.php`, `${site}/login/logout.php`, "https://idp.test/"].map((x) => R.pageKind(site, x))).toEqual(["home", "home", "launch", "other", null, null]);
  });
});
