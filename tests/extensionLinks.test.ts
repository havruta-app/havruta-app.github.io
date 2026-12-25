import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { browserFamily, CHROME_WEB_STORE_URL, EDGE_ADDONS_URL, isTestSite, manualZip, storeFor, storeHas, STORE_VERSIONS, storeVersion } from "../src/moodle/extensionLinks";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const UA = {
  chrome: CHROME, edge: `${CHROME} Edg/140.0.0.0`, opera: `${CHROME} OPR/120.0`,
  firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0",
  safari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1",
};

describe("extension store links", () => {
  it("knows the browser family", () => {
    expect(browserFamily(UA.chrome, 0)).toBe("chromium");
    expect(browserFamily(UA.chrome, 10)).toBe("chromium"); // a Windows laptop with a touch screen
    expect(browserFamily(UA.opera, 0)).toBe("chromium");
    expect(browserFamily(UA.edge, 0)).toBe("edge");
    expect(browserFamily(UA.firefox, 0)).toBe("firefox");
    expect(browserFamily(UA.safari, 0)).toBe("other");
    expect(browserFamily(UA.safari, 5)).toBe("other"); // an iPad that calls itself a Mac
    expect(browserFamily(UA.android, 5)).toBe("other");
    expect(browserFamily(UA.iphone, 5)).toBe("other");
  });
  it("Chrome and Edge each use their own store; Firefox has none yet", () => {
    expect(storeFor("chromium")).toEqual({ id: "chrome", url: CHROME_WEB_STORE_URL });
    expect(storeFor("edge")).toEqual({ id: "edge", url: EDGE_ADDONS_URL });
    expect(storeFor("edge", { chrome: "https://c", edge: "", firefox: "" })).toEqual({ id: "chrome", url: "https://c" });
    expect(storeFor("firefox")).toBeNull();
    expect(storeFor("other")).toBeNull();
    const urls = { chrome: "https://c", edge: "https://e", firefox: "https://f" };
    expect(storeFor("edge", urls)).toEqual({ id: "edge", url: "https://e" });
    expect(storeFor("firefox", urls)).toEqual({ id: "firefox", url: "https://f" });
  });
  it("knows what the store version can do", () => {
    expect(storeHas("0.6.0", "0.6.0")).toBe(true);
    expect(storeHas("0.7.0", "0.6.0")).toBe(false);
    expect(storeHas("0.7.0", "0.10.0")).toBe(true);
    expect(storeHas("0.6.0", STORE_VERSIONS.chrome)).toBe(true);
  });
  it("goes by the version in the store this browser installs from", () => {
    expect(storeVersion("chromium")).toBe(STORE_VERSIONS.chrome);
    expect(storeVersion("other")).toBe(STORE_VERSIONS.chrome);
    expect(storeVersion("edge")).toBe(STORE_VERSIONS[storeFor("edge")!.id]);
  });
  it("no other source file has a store address or the ZIP", () => {
    const files = execSync("git ls-files -co --exclude-standard src").toString().trim().split("\n").filter((f) => /\.(tsx?|json)$/.test(f) && f !== "src/moodle/extensionLinks.ts");
    expect(files.filter((f) => /chromewebstore\.google\.com|microsoftedge\.microsoft\.com|havruta-extension(-firefox)?\.zip/.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});

describe("the test site", () => {
  it("offers its own extension, and only there", () => {
    expect(isTestSite("havruta-dev.pages.dev")).toBe(true);
    expect(isTestSite("havruta-app.github.io")).toBe(false);
    expect(manualZip(false, true)).toBe("./havruta-extension-test.zip");
    expect(manualZip(true, true)).toBe("./havruta-extension-test-firefox.zip");
    expect(manualZip(false, false)).toBe("./havruta-extension.zip");
  });
});
