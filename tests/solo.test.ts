import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, getKV, setKV } from "../src/db/db";
import { vault } from "../src/crypto/vault";
import { closeFirstSync, FIRST_SYNC, firstStats, markFirstSync, type FirstSync } from "../src/moodle/firstSync";
import { detailFor, FULL, LIGHT_SCENE } from "../src/landing/orbit";
import { MODELS, monthSpend, priceOf, streamChat } from "../src/llm/client";

beforeEach(async () => { await db.delete(); await db.open(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("the card after the first real sync", () => {
  const state = () => getKV<FirstSync | null>(FIRST_SYNC, null);
  it("comes once, and never again after it was closed", async () => {
    expect(await markFirstSync({}, [], 5)).toBe(true);
    expect((await state())?.closed).toBeUndefined();
    await closeFirstSync();
    expect((await state())?.closed).toBe(true);
    expect(await markFirstSync({}, [], 5)).toBe(false); // the institution was removed and connected again
    expect((await state())?.closed).toBe(true);
  });
  it("does not come to someone who synced before the card existed, or adds a second institution", async () => {
    expect(await markFirstSync({ lastSyncOk: 1 }, [], 5)).toBe(false);
    expect(await markFirstSync({}, [{ lastSyncOk: 1 }], 5)).toBe(false);
    expect(await state()).toBeNull();
  });
  it("waits for a sync that brought courses", async () => {
    expect(await markFirstSync({}, [], 0)).toBe(false);
    expect(await markFirstSync({}, [{}], 1)).toBe(true);
  });
  it("tells only what is known", () => {
    const now = 1_000_000_000_000, at = (h: number) => now / 1000 + h * 3600;
    expect(firstStats({ courses: 0, due: [], average: null }, now)).toEqual([]);
    expect(firstStats({ courses: 6, due: [{ name: "old", due: at(-1) }], average: 0 }, now)).toEqual([{ k: "courses", count: 6 }]);
    expect(firstStats({ courses: 6, due: [{ name: "later", due: at(50) }, { name: "soon", due: at(5) }], average: 87.4 }, now)).toEqual([
      { k: "courses", count: 6 }, { k: "due", count: 2, name: "soon", at: at(5) }, { k: "average", n: 87.4 }]);
  });
});

describe("the estimated OpenAI price", () => {
  const model = "gpt-6.1-sol", s = { provider: "openai" as const, model };
  it("is there from the start, is marked, and the student's own price replaces it", () => {
    expect(MODELS.openai[0]).toMatchObject({ id: model, estimated: true });
    expect(priceOf(s)).toEqual({ in: 2, out: 10 });
    expect(priceOf(s, 300_000)).toEqual({ in: 4, out: 15 });
    expect(priceOf({ ...s, prices: { [model]: { in: 1, out: 5 } } }, 300_000)).toEqual({ in: 1, out: 5 });
    expect(priceOf({ ...s, prices: { [model]: { in: 1, out: 0 } } })).toEqual({ in: 2, out: 10 }); // half written
  });
  it("makes the monthly budget stop requests without any setup", async () => {
    await vault.create("123456"); await vault.set("llm:openai", "k");
    await setKV("settings.llm", { ...s, monthlyBudgetUsd: 1 });
    const line = (o: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start(c) { c.enqueue(line({ choices: [{ delta: { content: "ok" } }] })); c.enqueue(line({ choices: [], usage: { prompt_tokens: 100_000, completion_tokens: 100_000 } })); c.close(); } })));
    const ask = { system: "s", turns: [{ role: "user" as const, text: "hi" }], onText: () => {} };
    await streamChat(ask);
    expect(await monthSpend()).toBeCloseTo(1.2);
    await expect(streamChat(ask)).rejects.toMatchObject({ code: "BUDGET" });
  });
});

describe("the landing's 3D scene", () => {
  it("is light on a phone, a weak computer or a data saver, and full on a desktop", () => {
    const light = (o: { width: number; cores: number; saveData: boolean }) => detailFor(o);
    expect(light({ width: 1440, cores: 8, saveData: false })).toMatchObject(FULL);
    for (const o of [{ width: 375, cores: 8, saveData: false }, { width: 1440, cores: 4, saveData: false }, { width: 1440, cores: 8, saveData: true }]) {
      const d = light(o);
      expect(d.nodes).toBe(LIGHT_SCENE.nodes); expect(d.dpr).toBeLessThanOrEqual(1.5);
      expect(d.nodes / FULL.nodes).toBeLessThanOrEqual(0.5); expect(d.arcs / FULL.arcs).toBeLessThanOrEqual(0.5);
    }
    expect(light({ width: 375, cores: 4, saveData: false }).fps).toBe(30);
  });
});
