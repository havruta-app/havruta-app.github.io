import { beforeEach, describe, expect, it } from "vitest";
import { _resetAnalyticsForTests, notCountedHere, safeToCount, setCountedHere, startAnalytics } from "../src/analytics";

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };
(globalThis as any).sessionStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const TOKEN = "0123456789abcdef0123456789abcdef";
const doc = () => { const added: unknown[] = []; return { added, d: { createElement: () => ({ setAttribute() {} }), head: { append: (x: unknown) => added.push(x) } } as unknown as Document }; };

beforeEach(() => { store.clear(); _resetAnalyticsForTests(); });

describe("visit counting", () => {
  it("counts a visit that starts on the home screen", () => {
    const { added, d } = doc();
    expect(startAnalytics(TOKEN, { hash: "" }, d)).toBe(true);
    expect(added.length).toBe(1);
  });
  it("never counts deep links or the owner's device", () => {
    expect(safeToCount("#/admin")).toBe(false);
    expect(safeToCount("#join=abc")).toBe(false);
    setCountedHere(false);
    expect(notCountedHere()).toBe(true);
    expect(startAnalytics(TOKEN, { hash: "" }, doc().d)).toBe(false);
    setCountedHere(true);
    expect(startAnalytics(TOKEN, { hash: "" }, doc().d)).toBe(true);
  });
  it("is off when the person turned statistics off in Settings", () => {
    localStorage.setItem("havruta.usage.off", "1");
    expect(startAnalytics(TOKEN, { hash: "" }, doc().d)).toBe(false);
    localStorage.removeItem("havruta.usage.off");
    expect(startAnalytics(TOKEN, { hash: "" }, doc().d)).toBe(true);
  });
  it("does nothing without a token", () => { expect(startAnalytics(null, { hash: "" }, doc().d)).toBe(false); });
});
