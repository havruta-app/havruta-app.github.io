import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";

/** Google's window, counted. */
let windows: { scope: string; login_hint?: string }[] = [];
const DRIVE = "https://www.googleapis.com/auth/drive.file", CAL = "https://www.googleapis.com/auth/calendar.app.created";
vi.stubGlobal("window", { google: { accounts: { oauth2: {
  initTokenClient: (c: { scope: string; login_hint?: string; callback: (r: object) => void }) => ({ requestAccessToken: () => { windows.push(c); c.callback({ access_token: `t${windows.length}`, expires_in: 3600, scope: c.scope }); } }),
  revoke: () => {},
} } } });
let status = 200;
vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(String(u).includes("/about") ? { user: { emailAddress: "noa@example.com" } } : { files: [], id: "f" }), { status }));

async function reload(unlock = true) {
  vi.resetModules();
  const [{ vault }, { db, setKV }, g] = await Promise.all([import("../src/crypto/vault"), import("../src/db/db"), import("../src/cloud/gdrive")]);
  if (unlock && (await vault.exists())) await vault.unlock("sod-1234");
  return { vault, db, setKV, g };
}
beforeEach(async () => {
  const { vault, db, setKV } = await reload(false);
  await Promise.all(db.tables.map((t) => t.clear()));
  await vault.create("sod-1234"); await setKV("settings.googleClientId", "id");
  windows = []; status = 200;
});

it("one window an hour: a refresh and the calendar use the same access", async () => {
  let { g, vault } = await reload();
  await g.adoptToken(await g.googleToken(`${DRIVE} ${CAL}`, "select_account"));
  expect(windows).toHaveLength(1);
  ({ g, vault } = await reload());
  expect(await g.gdrive.silentReady()).toBe(true);
  await g.gdrive.read("x");
  expect((await g.googleToken(CAL)).token).toBe("t1");
  expect(windows).toHaveLength(1);
  expect(JSON.stringify(await vault.exportBlob())).not.toContain("gdrive-access"); // never in the cloud copy
});
it("locked, it can't be used", async () => {
  let { g } = await reload();
  await g.gdrive.connect();
  ({ g } = await reload(false));
  expect(await g.gdrive.silentReady()).toBe(false);
});
it("a missing permission, an old access or a refusal asks again, for the same account", async () => {
  let { g, vault } = await reload();
  await g.gdrive.connect();
  await g.googleToken(CAL);
  expect(windows).toHaveLength(2); expect(windows[1].login_hint).toBe("noa@example.com");
  status = 401; await g.gdrive.read("x").catch(() => {});
  expect(await g.gdrive.silentReady()).toBe(false);
  await vault.set("device:gdrive-access", JSON.stringify({ token: "old", exp: Date.now() - 1 }));
  ({ g } = await reload());
  expect(await g.gdrive.silentReady()).toBe(false);
});
it("disconnecting forgets it", async () => {
  let { g } = await reload();
  await g.gdrive.connect(); await g.gdrive.disconnect();
  ({ g } = await reload());
  expect(await g.gdrive.silentReady()).toBe(false);
});
