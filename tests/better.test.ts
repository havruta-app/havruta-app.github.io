process.env.TZ = "Asia/Jerusalem";
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setKV } from "../src/db/db";
import { vault } from "../src/crypto/vault";
import { BACKUP, syncNow, VAULT } from "../src/cloud";
import type { CloudProvider } from "../src/cloud/types";
import { isDue, newCard } from "../src/study/srs";
import { review } from "../src/flashcards/fsrs";
import { MODELS, getLlmSettings, monthSpend, priceOf, streamChat } from "../src/llm/client";
import { fetchJson, OURS } from "../src/schedule/source";
import { detectRoles } from "../src/moodle/sync";

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); vi.stubGlobal("location", { origin: "https://x", pathname: "/", hash: "" }); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the backup in the cloud", () => {
  it("is sent again only when something changed, here or there", async () => {
    await vault.create("123456");
    const files = new Map<string, unknown>(), sent: string[] = [];
    const p = { id: "folder", name: "M", available: async () => true, connected: async () => "m", connect: async () => "m", disconnect: async () => {}, silentReady: async () => true, saveText: async () => {},
      read: async (n: string) => (files.has(n) ? { data: structuredClone(files.get(n)), etag: "1" } : null), write: async (n: string, d: unknown) => { sent.push(n); files.set(n, JSON.parse(JSON.stringify(d))); } } as unknown as CloudProvider;
    const go = async () => { sent.length = 0; await syncNow(p); return sent.filter((n) => n === BACKUP || n === VAULT); };
    await db.grades.put({ id: "c:1", courseId: "c", itemId: 1, name: "Exam", raw: 90, min: 0, max: 100 } as never);
    expect(await go()).toEqual([BACKUP, VAULT]);
    await go(); // the first merge writes a few empty lists of its own
    expect(await go()).toEqual([]);
    await db.grades.update("c:1", { raw: 95 }); // only the encrypted part changed
    expect(await go()).toEqual([BACKUP]);
    expect(await go()).toEqual([]);
    const other = structuredClone(files.get(BACKUP)) as { exportedAt: number; sha256?: string }; other.exportedAt++; delete other.sha256; files.set(BACKUP, other); // another device wrote
    expect(await go()).toEqual([BACKUP]);
    await vault.set("llm:openai", "k");
    expect(await go()).toEqual([VAULT]);
  });
});

describe("cards wait by day", () => {
  const at = (d: number, h: number, m = 0) => new Date(2027, 4, d, h, m).getTime();
  const card = newCard({ courseId: "c", front: "a", back: "b" }, at(1, 9));
  it("one learned in the evening is ready the next morning, and not the same night", () => {
    const next = review(card, "hard", at(3, 22));
    expect(isDue(next, at(3, 23, 59))).toBe(false); expect(isDue(next, at(4, 1))).toBe(false);
    expect(isDue(next, at(4, 7))).toBe(true);
  });
  it("after midnight still counts as the evening before", () => { expect(isDue(review(card, "hard", at(4, 1)), at(4, 8))).toBe(true); });
  it("a card from before, due at some hour today, is ready in the morning", () => { expect(isDue({ due: at(4, 21) }, at(4, 8))).toBe(true); expect(isDue({ due: at(5, 21) }, at(4, 8))).toBe(false); });
});

describe("the AI budget", () => {
  const ask = { system: "s".repeat(3600), turns: [{ role: "user" as const, text: "hi" }], onText: () => {} };
  const line = (o: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
  beforeEach(async () => { await vault.create("123456"); await vault.set("llm:openai", "k"); });
  const settings = (prices?: Record<string, { in: number; out: number }>) => setKV("settings.llm", { provider: "openai", model: "some-model", monthlyBudgetUsd: 1, prices });
  it("holds for another provider once its price is written", async () => {
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start(c) { c.enqueue(line({ choices: [{ delta: { content: "ok" } }] })); c.enqueue(line({ usage: { prompt_tokens: 500_000, completion_tokens: 100_000 } })); c.close(); } })));
    await settings(); await streamChat(ask); expect(await monthSpend()).toBe(0);
    await settings({ "some-model": { in: 1, out: 10 } }); await streamChat(ask);
    expect(await monthSpend()).toBeCloseTo(1.5);
    await expect(streamChat(ask)).rejects.toMatchObject({ code: "BUDGET" });
  });
  it("an answer stopped in the middle is counted, a refused key is not", async () => {
    await settings({ "some-model": { in: 10, out: 10 } });
    vi.stubGlobal("fetch", async () => new Response("bad", { status: 401 }));
    await expect(streamChat(ask)).rejects.toMatchObject({ code: "BAD_KEY" });
    expect(await monthSpend()).toBe(0);
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start(c) { c.enqueue(line({ choices: [{ delta: { content: "half an answer" } }] })); setTimeout(() => c.error(new DOMException("x", "AbortError")), 5); } })));
    await expect(streamChat(ask)).rejects.toThrow();
    expect(await monthSpend()).toBeGreaterThan(0.009);
  });
  it("a model its provider switched off is replaced, and another choice is left alone", async () => {
    await setKV("settings.llm", { provider: "openai", model: "gpt-5", monthlyBudgetUsd: 1 });
    expect((await getLlmSettings()).model).not.toBe("gpt-5");
    await setKV("settings.llm", { provider: "openai", model: "gpt-5.5", monthlyBudgetUsd: 1 });
    expect((await getLlmSettings()).model).toBe("gpt-5.5");
    for (const p of Object.values(MODELS)) expect(p.map((m) => m.id)).not.toContain("gpt-5");
  });
  it("a long question to Haiku costs its long price, for all of it", () => {
    const haiku = { provider: "anthropic" as const, model: "claude-haiku-5-5" };
    expect(priceOf(haiku, 100_000)).toEqual({ in: 0.1, out: 0.5 });
    expect(priceOf(haiku, 100_001)).toEqual({ in: 0.5, out: 2.5 });
  });
  it("a price needs both numbers, and ours wins", () => {
    expect(priceOf({ provider: "openai", model: "m", prices: { m: { in: 1, out: 0 } } })).toBeNull();
    expect(priceOf({ provider: "anthropic", model: "claude-opus-5-5", prices: { "claude-opus-5-5": { in: 1, out: 1 } } })).toEqual({ in: 4, out: 20 });
  });
});

it("timetable files come from the mirror when GitHub does not answer, before the original project", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (u: string) => { asked.push(u); if (u.startsWith(OURS)) throw new TypeError("blocked"); return new Response("[1]"); });
  expect(await fetchJson([`${OURS}/tau/info.json`, "https://upstream/info.json"])).toEqual([1]);
  expect(asked).toEqual([`${OURS}/tau/info.json`, "https://cdn.jsdelivr.net/gh/havruta-app/havruta-app.github.io@data/tau/info.json"]);
});

it("forty courses are asked about a few at a time", async () => {
  let now = 0, most = 0;
  const client = { myCourseProfiles: async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 1)); now--; return []; }, administrationOptions: async () => ({ courses: [] }) };
  await detectRoles(client as never, 1, Array.from({ length: 40 }, (_, i) => i));
  expect(most).toBeLessThanOrEqual(4);
});
