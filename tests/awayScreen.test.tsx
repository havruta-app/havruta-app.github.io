// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/components/ErrorBoundary";

vi.mock("../src/pwa/heal", async (real) => ({ ...(await real<object>()), heal: vi.fn(async () => false) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.restoreAllMocks());
const draw = async (e: Error) => { vi.spyOn(console, "error").mockImplementation(() => {}); const box = document.createElement("div"), Bad = () => { throw e; }; await act(async () => { createRoot(box, { onCaughtError() {} }).render(<ErrorBoundary><Bad /></ErrorBoundary>); }); return box; };

it("a page that isn't on the device yet, with no network: said calmly, and it loads when the network is back", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false); const reload = vi.spyOn(location, "reload").mockImplementation(() => {});
  const box = await draw(new Error("Unable to preload CSS for /assets/PaperPick.css")); expect(box.querySelector("[data-away]")).toBeTruthy(); expect(box.querySelector("[role=alert]")).toBeNull();
  dispatchEvent(new Event("online")); expect(reload).toHaveBeenCalledTimes(1);
});
it("a real crash still gets the recovery screen, also with no network", async () => { vi.spyOn(navigator, "onLine", "get").mockReturnValue(false); const box = await draw(new TypeError("x is undefined")); expect(box.querySelector("[role=alert]")).toBeTruthy(); });
