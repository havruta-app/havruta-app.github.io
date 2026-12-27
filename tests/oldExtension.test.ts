import { describe, expect, it } from "vitest";
import { extensionOutdated, extensionSupportsFiles, LATEST_EXTENSION } from "../src/moodle/extension";
import { extensionSupportsSession } from "../src/moodle/extensionBridge";
import { RENEW_VERSION } from "../src/moodle/renew";
import { LOGIN_FIRST_FIXED, RELOGIN_VERSION, STORE_VERSIONS } from "../src/moodle/extensionLinks";
import manifest from "../extension/manifest.json";

/** What a student with an older copy of the extension gets: a feature is offered only from the version that has it. */
describe("older versions of the extension", () => {
  const has = (v: string) => [extensionSupportsFiles(v), !extensionOutdated(v, "0.8.0"), extensionSupportsSession(v), !extensionOutdated(v, "0.10.0"), !extensionOutdated(v, RENEW_VERSION), !extensionOutdated(v, RELOGIN_VERSION), !extensionOutdated(v, LOGIN_FIRST_FIXED)].map(Number).join("");
  it.each([["0.5.0", "0000000"], ["0.6.0", "0000000"], ["0.7.0", "1000000"], ["0.8.0", "1100000"], ["0.9.0", "1110000"], ["0.10.0", "1111000"], ["0.11.0", "1111100"], ["0.12.0", "1111110"], ["0.12.1", "1111111"]])("%s", (v, want) => expect(has(v)).toBe(want));
  it("the repo, the app and the stores name the same version", () => {
    expect(manifest.version).toBe(LATEST_EXTENSION);
    for (const v of Object.values(STORE_VERSIONS)) expect(extensionOutdated(v)).toBe(false);
  });
  it("no extension at all: nothing is offered", () => { expect(extensionSupportsFiles(null)).toBe(false); expect(extensionSupportsSession(null)).toBe(false); });
});
