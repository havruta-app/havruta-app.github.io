// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
const saveBytes = vi.fn();
vi.mock("../src/moodle/fileDownload", () => ({ saveBytes }));
vi.mock("../src/components/fx", () => ({ toast: vi.fn() }));
import { giveBack } from "../src/pdf-studio/save";
import type { Session } from "../src/pdf-studio/session";

const s = { view: { name: "סיכום" }, bytes: async () => new Uint8Array([37, 80, 68, 70]) } as unknown as Session, t = (k: string) => k;
const on = (coarse: boolean, share?: (d: { files: File[] }) => Promise<void>) => {
  vi.stubGlobal("matchMedia", () => ({ matches: coarse })); Object.assign(navigator, { share, canShare: share && (() => true) });
};
beforeEach(() => saveBytes.mockClear());
describe("handing the updated PDF out", () => {
  it("on a phone opens the share window with a real .pdf file", async () => {
    const share = vi.fn(async (_: { files: File[] }) => {}); on(true, share); expect(await giveBack(s, t)).toBe("shared");
    const f = share.mock.calls[0][0].files[0]; expect([f.name, f.type, f.size]).toEqual(["סיכום.pdf", "application/pdf", 4]); expect(saveBytes).not.toHaveBeenCalled();
  });
  it("downloads on a computer, in a browser that can't share, and when sharing fails; closing the window does nothing", async () => {
    on(false, async () => {}); expect(await giveBack(s, t)).toBe("saved"); on(true); expect(await giveBack(s, t)).toBe("saved");
    on(true, async () => { throw Object.assign(new Error(), { name: "NotAllowedError" }); }); expect(await giveBack(s, t)).toBe("saved"); expect(saveBytes).toHaveBeenCalledTimes(3); expect(saveBytes.mock.calls[0][1]).toBe("סיכום.pdf");
    on(true, async () => { throw Object.assign(new Error(), { name: "AbortError" }); }); expect(await giveBack(s, t)).toBe("cancelled"); expect(saveBytes).toHaveBeenCalledTimes(3);
  });
});
