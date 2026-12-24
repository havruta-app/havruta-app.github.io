/** A token that ended is replaced without asking, the call goes on, and nobody else's token gets in. */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ kept: new Map<string, string>(), ask: vi.fn(), has: true, version: "0.11.0", clicked: true }));
vi.mock("../src/crypto/vault", () => ({ vault: { get: async (k: string) => h.kept.get(k) ?? null, set: async (k: string, v: string) => void h.kept.set(k, v), remove: async () => {} } }));
vi.mock("../src/moodle/extension", async (real) => ({ ...(await real<object>()), detectExtension: async () => h.has, extensionVersion: () => h.version }));
vi.mock("../src/moodle/extensionBridge", () => ({ askNewToken: h.ask, interactive: () => h.clicked }));
import { db, setKV, type Account } from "../src/db/db";
import { clientFor } from "../src/moodle/sync";

const account: Account = { id: "a", institutionId: "il-technion", siteUrl: "https://m.example", userId: 7, fullname: "S", tokenRef: "moodle:a", createdAt: 1 };
const calls: string[] = [];
let who = 7, code = "invalidtoken", denied = "";
beforeEach(async () => {
  calls.length = 0; who = 7; code = "invalidtoken"; denied = ""; h.has = true; h.version = "0.11.0"; h.clicked = true;
  h.kept.clear(); h.kept.set("moodle:a", "old"); h.ask.mockReset().mockResolvedValue({ token: "new" });
  await db.accounts.put({ ...account, status: "expired" }); await setKV("renew.failed.a", 0);
  vi.stubGlobal("fetch", async (_: string, i: { body: URLSearchParams }) => {
    const fn = i.body.get("wsfunction")!, token = i.body.get("wstoken")!;
    calls.push(`${token}:${fn}`);
    if (token !== "new" && !denied) return new Response(JSON.stringify({ exception: "x", errorcode: code, message: "Access control exception" }));
    if (fn === denied) return new Response(JSON.stringify({ exception: "x", errorcode: "accessexception", message: "Access control exception" }));
    return new Response(JSON.stringify(fn === "core_webservice_get_site_info" ? { userid: who } : { fn }));
  });
});

describe("renewing a Moodle token", () => {
  it("many calls at once: one renewal, every call answered, the account is fine again", async () => {
    const c = await clientFor(account);
    expect(await Promise.all(["x", "y", "z"].map((f) => c.call(f)))).toEqual([{ fn: "x" }, { fn: "y" }, { fn: "z" }]);
    expect(h.ask).toHaveBeenCalledTimes(1);
    expect(h.kept.get("moodle:a")).toBe("new");
    expect((await db.accounts.get("a"))!.status).toBe("ok");
    expect(c.fileUrl("https://m.example/webservice/pluginfile.php/1/a.pdf")).toContain("token=new");
  });
  it("sites that don't say why: the basic call tells an ended token from a function that is not allowed", async () => {
    code = "accessexception";
    expect(await (await clientFor(account)).call("x")).toEqual({ fn: "x" });
    h.ask.mockClear(); denied = "y";
    const c = await clientFor(account);
    await expect(c.call("y")).rejects.toMatchObject({ code: "accessexception" });
    await expect(c.call("y")).rejects.toMatchObject({ code: "accessexception" });
    expect(h.ask).not.toHaveBeenCalled();
    expect(calls.filter((x) => x.endsWith("site_info") && !x.startsWith("old")).length).toBeLessThanOrEqual(2);
  });
  it("another student logged in to this browser: their token is not taken", async () => {
    who = 8;
    await expect((await clientFor(account)).call("x")).rejects.toMatchObject({ code: "invalidtoken" });
    expect(h.kept.get("moodle:a")).toBe("old");
    expect((await db.accounts.get("a"))!.status).toBe("expired");
  });
  it("a phone, or an older extension: asks to reconnect, as before", async () => {
    h.has = false;
    await expect((await clientFor(account)).call("x")).rejects.toMatchObject({ code: "invalidtoken" });
    h.has = true; h.version = "0.10.0";
    await expect((await clientFor(account)).call("x")).rejects.toMatchObject({ code: "invalidtoken" });
    expect(h.ask).not.toHaveBeenCalled();
  });
  it("by itself it does not open tab after tab; a click may", async () => {
    h.ask.mockResolvedValue({ error: "NEEDS_LOGIN" }); h.clicked = false;
    const c = await clientFor(account);
    for (let i = 0; i < 2; i++) await expect(c.call("x")).rejects.toMatchObject({ code: "invalidtoken" });
    h.clicked = true;
    await expect(c.call("x")).rejects.toMatchObject({ code: "invalidtoken" });
    expect(h.ask.mock.calls.map((a) => a[1])).toEqual([true, false, true]);
  });
});
