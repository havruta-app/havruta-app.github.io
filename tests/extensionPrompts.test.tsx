// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import en from "../src/i18n/en.json";
import { ExtensionGuide } from "../src/components/ExtensionGuide";
import { SealedAttachment } from "../src/components/SealedAttachment";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const AMO = "https://addons.mozilla.org/addon/havruta-moodle-connector/";
const FF = "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0";
const PHONE = "Mozilla/5.0 (Android 15; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0";
let root: Root, box: HTMLElement;

beforeAll(async () => { await i18next.use(initReactI18next).init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } }); });
beforeEach(() => { box = document.body.appendChild(document.createElement("div")); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const as = (ua: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);

/** The one-click button of Firefox's store, with the ZIP folded below. */
function expectFirefoxStore() {
  const a = box.querySelector<HTMLAnchorElement>(`a[href="${AMO}"]`)!;
  expect(a.textContent).toContain("Install from Firefox Add-ons");
  expect([a.target, a.rel]).toEqual(["_blank", "noopener noreferrer"]);
  expect(box.querySelector<HTMLDetailsElement>('[data-testid="ext-manual"]')!.open).toBe(false);
  expect(box.querySelector('[data-testid="ext-manual"] a[download]')!.getAttribute("href")).toBe("./havruta-extension-firefox.zip");
  expect(box.textContent).not.toMatch(/coming soon|chrome web store/i);
}

it.each(["0.1.0", "0.7.0", "0.8.0", "0.10.0", "0.12.1"])("Firefox installs from its own store in one click (a feature that needs %s)", async (needs) => {
  as(FF);
  await act(async () => { root.render(<ExtensionGuide needs={needs} />); });
  expectFirefoxStore();
  expect(box.textContent).not.toContain("The store has");
});

const file = { url: "https://drive.google.com/file/d/ID1234567890/view", name: "sum.pdf", size: 10, sealed: { v: 1, k: "x" } } as unknown as Parameters<typeof SealedAttachment>[0]["a"];
const open = async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("blocked"); }));
  await act(async () => { root.render(<SealedAttachment a={file} />); });
  await act(async () => { box.querySelector("button")!.click(); });
  await vi.waitFor(async () => { await act(async () => {}); expect(box.textContent).toContain("Download the encrypted file"); }, 8000);
};

it("an encrypted group file from Drive offers the extension in Firefox", async () => {
  as(FF);
  await open();
  await vi.waitFor(async () => { await act(async () => {}); expectFirefoxStore(); }, 8000);
}, 20_000);

it("on a phone the encrypted file offers no install", async () => {
  as(PHONE);
  await open();
  expect(box.querySelector(`a[href="${AMO}"]`)).toBeNull();
  expect(box.textContent).not.toContain("0.10.0");
}, 20_000);
