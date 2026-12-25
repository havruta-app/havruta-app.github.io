import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { vault, deriveKey, seal, open, b64 } from "../src/crypto/vault";
import { courseHash, semesterFromStart } from "../src/crypto/hash";
import { encodeParams, MoodleClient, requestToken } from "../src/moodle/client";
import { resolveBaseUrl, academicYY } from "../src/moodle/institutions";
import { inviteLink, parseInvite, createGroup } from "../src/social/groups";
import { encryptForGroup, decryptForGroup } from "../src/social/nostr";
import { pickCampaign, topicsFor, type Campaign } from "../src/ads/manifest";
import { db, setKV, getKV } from "../src/db/db";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";

describe("vault", () => {
  it("round-trips AES-GCM with a PBKDF2 key", async () => {
    const key = await deriveKey("123456", crypto.getRandomValues(new Uint8Array(16)), 1000);
    const s = await seal(key, "secret-token");
    expect(s.ct).not.toContain("secret");
    expect(await open(key, s)).toBe("secret-token");
  });

  it("creates, locks, rejects a wrong PIN and unlocks", async () => {
    await vault.wipe();
    await vault.create("correct-pin");
    await vault.set("llm:anthropic", "sk-ant-xyz");
    const stored = JSON.stringify(await getKV("vault.secrets", {}));
    expect(stored).not.toContain("sk-ant-xyz");
    vault.lock();
    await expect(vault.get("llm:anthropic")).rejects.toThrow("LOCKED");
    await expect(vault.unlock("wrong-pin")).rejects.toThrow("BAD_PIN");
    await vault.unlock("correct-pin");
    expect(await vault.get("llm:anthropic")).toBe("sk-ant-xyz");
  }, 20000);

  it("rejects short PINs", async () => {
    await expect(vault.create("123")).rejects.toThrow("PIN_TOO_SHORT");
  });
});

describe("course hash", () => {
  it("is deterministic and normalises case/whitespace", async () => {
    const a = await courseHash("il-tau", "  0368-2157 ", "2026A");
    const b = await courseHash("il-tau", "0368-2157", "2026a");
    const c = await courseHash("il-huji", "0368-2157", "2026A");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("maps start dates to semesters", () => {
    expect(semesterFromStart(Date.UTC(2026, 9, 18) / 1000)).toBe("2026A");
    expect(semesterFromStart(Date.UTC(2027, 2, 1) / 1000)).toBe("2026B");
    expect(semesterFromStart(Date.UTC(2027, 6, 1) / 1000)).toBe("2026S");
    expect(semesterFromStart(0)).toBe("unknown");
  });
});

describe("moodle client", () => {
  it("encodes nested params Moodle-style", () => {
    const p = encodeParams({ courseids: [1, 2], options: [{ name: "a", value: "b" }], flag: true });
    expect(p.toString()).toBe("courseids%5B0%5D=1&courseids%5B1%5D=2&options%5B0%5D%5Bname%5D=a&options%5B0%5D%5Bvalue%5D=b&flag=1");
  });

  it("calls server.php with the token and surfaces Moodle exceptions", async () => {
    const calls: { url: string; body: string }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      const fn = new URLSearchParams(String(init.body)).get("wsfunction");
      if (fn === "core_webservice_get_site_info") return new Response(JSON.stringify({ userid: 7, fullname: "Dana", sitename: "X", lang: "he", functions: [] }));
      return new Response(JSON.stringify({ exception: "moodle_exception", errorcode: "invalidtoken", message: "Invalid token" }));
    }) as typeof fetch;
    const c = new MoodleClient({ siteUrl: "https://moodle.example.ac.il", token: "T0K", fetchImpl: fake });
    expect((await c.siteInfo()).userid).toBe(7);
    expect(calls[0].url).toBe("https://moodle.example.ac.il/webservice/rest/server.php");
    expect(calls[0].body).toContain("wstoken=T0K");
    await expect(c.courses(7)).rejects.toThrow("Invalid token");
  });

  it("reports CORS/network failures distinctly", async () => {
    const failing = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    await expect(requestToken("https://x", "u", "p", { fetchImpl: failing })).rejects.toMatchObject({ code: "cors" });
  });

  it("resolves yearly-rotating base URLs", () => {
    expect(resolveBaseUrl({ baseUrl: "https://moodle{yy}.technion.ac.il" }, "26")).toBe("https://moodle26.technion.ac.il");
    expect(academicYY(new Date(2026, 11, 16))).toBe("26");
    expect(academicYY(new Date(2027, 2, 1))).toBe("26");
  });
});

describe("groups", () => {
  it("invite links round-trip and keep the key in the fragment", async () => {
    const g = await createGroup("Calculus crew", "abc123");
    const link = inviteLink(g, "https://havruta.app/");
    expect(link.startsWith("https://havruta.app/#join=")).toBe(true);
    const parsed = parseInvite(new URL(link).hash)!;
    expect(parsed).toMatchObject({ id: g.id, name: g.name, courseHash: "abc123", key: g.key });
    expect(parseInvite("#join=garbage")).toBeNull();
  });

  it("encrypts group posts so only key holders can read", async () => {
    const g = await createGroup("G", "h");
    const other = await createGroup("H", "h");
    const ct = await encryptForGroup(g.key, "hello group");
    expect(ct).not.toContain("hello");
    expect(await decryptForGroup(g.key, ct)).toBe("hello group");
    await expect(decryptForGroup(other.key, ct)).rejects.toBeTruthy();
    expect(b64.decode(g.key).length).toBe(32);
  });
});

describe("ads", () => {
  const all: Campaign[] = [
    { id: "house", kind: "house", topics: ["*"], lang: ["he", "en"], title: {}, body: {}, url: "#", cta: {} },
    { id: "dev", kind: "sponsored", topics: ["cs"], lang: ["en"], title: {}, body: {}, url: "#", cta: {} },
  ];
  it("matches by course topic on-device and falls back to house tips", () => {
    expect(topicsFor("מבוא למדעי המחשב")).toContain("cs");
    expect(pickCampaign(all, "Intro to Computer Science", "en", 0)?.id).toBe("dev");
    expect(pickCampaign(all, "Medieval history", "en", 0)?.id).toBe("house");
    expect(pickCampaign(all, "Intro to Computer Science", "he", 0)?.id).toBe("house");
  });
});

describe("snapshot merge", () => {
  it("is last-writer-wins for settings and keeps the max vote count", async () => {
    await db.posts.put({ id: "p1", courseHash: "h", kind: "question", author: "a", body: "x", tags: [], createdAt: 1, upvotes: 5 });
    await setKV("settings.displayName", "new");
    const snap = await exportSnapshot();
    snap.posts[0].upvotes = 2;
    snap.kv = snap.kv.map((r) => (r.key === "settings.displayName" ? { ...r, value: "old", updatedAt: 1 } : r));
    snap.sha256 = undefined; // edited by hand, like a backup from before integrity hashes
    await importSnapshot(snap);
    expect((await db.posts.get("p1"))!.upvotes).toBe(5);
    expect(await getKV("settings.displayName", "")).toBe("new");
  });
});

import { classifyRoles, roleFromAdminOptions, normaliseName } from "../src/moodle/roles";

describe("course roles", () => {
  it("recognises default and Hebrew custom staff roles", () => {
    expect(classifyRoles([{ shortname: "editingteacher", name: "Teacher" }])).toBe("staff");
    expect(classifyRoles([{ shortname: "teacher", name: "Non-editing teacher" }])).toBe("staff");
    expect(classifyRoles([{ shortname: "tirgul", name: "מתרגל/ת" }])).toBe("staff");
    expect(classifyRoles([{ shortname: "x1", name: "עוזר הוראה" }])).toBe("staff");
    expect(classifyRoles([{ shortname: "student", name: "Student" }])).toBe("student");
    expect(classifyRoles([{ shortname: "stud", name: "סטודנט" }])).toBe("student");
    expect(classifyRoles([{ shortname: "guest", name: "Guest" }])).toBe("unknown");
    // A TA who is also enrolled as student counts as staff.
    expect(classifyRoles([{ shortname: "student" }, { shortname: "teacher" }])).toBe("staff");
  });

  it("falls back to course administration options", () => {
    expect(roleFromAdminOptions([{ name: "update", available: true }])).toBe("staff");
    expect(roleFromAdminOptions([{ name: "gradebook", available: false }, { name: "notes", available: true }])).toBe("student");
  });

  it("normalises names for roster matching", () => {
    expect(normaliseName("  Dana   Levi ")).toBe("dana levi");
  });
});

describe("Moodle calendar deadlines", () => {
  it("sends the parameter names Moodle accepts and pages past 50 events", async () => {
    const bodies: URLSearchParams[] = [];
    const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i, name: `e${from + i}`, timesort: 1000 + from + i, course: { id: 1 } }));
    const fake = (async (_url: string, init: RequestInit) => {
      const b = new URLSearchParams(String(init.body));
      bodies.push(b);
      const events = b.get("aftereventid") === "0" ? page(1, 50) : page(51, 3);
      return new Response(JSON.stringify({ events, firstid: events[0].id, lastid: events[events.length - 1].id }));
    }) as unknown as typeof fetch;
    const c = new MoodleClient({ siteUrl: "https://moodle.example.ac.il", token: "T", fetchImpl: fake });
    const { events } = await c.actionEvents(100, 200);
    expect(events).toHaveLength(53);
    expect(bodies).toHaveLength(2);
    expect(bodies[0].get("limitnum")).toBe("50");
    expect(bodies[0].has("limittonum")).toBe(false);
    expect(bodies[0].get("timesortfrom")).toBe("100");
    expect(bodies[1].get("aftereventid")).toBe("50");
  });
});

describe("Moodle calendar fallback", () => {
  it("retries with fewer parameters when the site rejects one", async () => {
    const seen: string[][] = [];
    const fake = (async (_url: string, init: RequestInit) => {
      const keys = [...new URLSearchParams(String(init.body)).keys()].filter((k) => !["wstoken", "wsfunction", "moodlewsrestformat"].includes(k));
      seen.push(keys);
      if (keys.includes("limittononsuspendedevents")) return new Response(JSON.stringify({ exception: "invalid_parameter_exception", errorcode: "invalidparameter", message: "Invalid parameter value detected", debuginfo: "limittononsuspendedevents" }));
      return new Response(JSON.stringify({ events: [{ id: 1, name: "quiz", timesort: 150, course: { id: 1 } }] }));
    }) as unknown as typeof fetch;
    const c = new MoodleClient({ siteUrl: "https://m.example", token: "T", fetchImpl: fake });
    const r = await c.actionEvents(100, 200);
    expect(r.variant).toBe("paged");
    expect(r.events).toHaveLength(1);
    expect(seen).toHaveLength(2);
  });
  it("does not retry other errors", async () => {
    const fake = (async () => new Response(JSON.stringify({ exception: "x", errorcode: "accessexception", message: "Access control exception" }))) as unknown as typeof fetch;
    const c = new MoodleClient({ siteUrl: "https://m.example", token: "T", fetchImpl: fake });
    await expect(c.actionEvents(1, 2)).rejects.toMatchObject({ code: "accessexception" });
  });
});

import { DEFAULT_RELAYS, relays } from "../src/social/nostr";
import { setKV as setKv2 } from "../src/db/db";
describe("relay list", () => {
  it("moves users off an old saved default list, but keeps a list they chose", async () => {
    await setKv2("settings.relays", ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.nostr.band"]);
    expect(await relays()).toEqual(DEFAULT_RELAYS);
    await setKv2("settings.relays", ["wss://my.relay"]);
    expect(await relays()).toEqual(["wss://my.relay"]);
    await setKv2("settings.relays", null);
    expect(await relays()).toEqual(DEFAULT_RELAYS);
  });
});

describe("role detection, wider", () => {
  it("recognises custom TA roles", () => {
    for (const r of [{ shortname: "teacher_ne", name: "" }, { shortname: "assistantteacher" }, { shortname: "ta", name: "TA" }, { shortname: "x", name: "מדריך/ה" }, { shortname: "checker", name: "Checker" }, { shortname: "y", name: "אחראי/ת תרגול" }]) {
      expect(classifyRoles([r]), JSON.stringify(r)).toBe("staff");
    }
    expect(classifyRoles([{ shortname: "student_tech", name: "סטודנט/ית" }])).toBe("student");
    expect(classifyRoles([{ shortname: "data", name: "Data entry" }])).toBe("unknown");
  });
  it("treats course report access as staff (non-editing teachers keep it, students never have it)", () => {
    expect(roleFromAdminOptions([{ name: "reports", available: true }, { name: "update", available: false }])).toBe("staff");
    expect(roleFromAdminOptions([{ name: "badges", available: true }, { name: "reports", available: false }])).toBe("student");
  });
});

import { canonicalSite } from "../src/moodle/sync";
describe("canonical Moodle address", () => {
  it("takes Moodle's own wwwroot when it is the same site", () => {
    expect(canonicalSite("https://moodle26.technion.ac.il", "https://moodle26.technion.ac.il/")).toBe("https://moodle26.technion.ac.il");
    expect(canonicalSite("https://Moodle.Example.ac.il", "https://www.moodle.example.ac.il/moodle")).toBe("https://www.moodle.example.ac.il/moodle");
  });
  it("never switches site or downgrades to http", () => {
    expect(canonicalSite("https://a.ac.il", "https://evil.com")).toBe("https://a.ac.il");
    expect(canonicalSite("https://a.ac.il", "http://a.ac.il")).toBe("https://a.ac.il");
    expect(canonicalSite("https://a.ac.il", undefined)).toBe("https://a.ac.il");
  });
});

import { decodeTokenUrl, signedFor, siteVariants } from "../extension/token.js";
import { createHash } from "node:crypto";
describe("extension: launch tokens", () => {
  const md5 = (s: string) => createHash("md5").update(s).digest("hex");
  const tokenUrl = (scheme: string, wwwroot: string, passport: string, token = "abc123TOKEN") =>
    `${scheme}://token=${Buffer.from(`${md5(wwwroot + passport)}:::${token}:::priv`).toString("base64")}`;
  it("accepts a signature made with a slightly different wwwroot", () => {
    for (const root of ["https://moodle.ac.il", "https://moodle.ac.il/", "http://moodle.ac.il", "https://www.moodle.ac.il", "https://MOODLE.ac.il".toLowerCase()]) {
      const d = decodeTokenUrl(tokenUrl("moodlemobile", root, "77"));
      expect(signedFor(d!.signature, "https://moodle.ac.il", "77"), root).toBe(true);
    }
    expect(siteVariants("https://m.ac.il/moodle/")).toContain("http://www.m.ac.il/moodle");
  });
  it("rejects a token signed for another site or passport", () => {
    const d = decodeTokenUrl(tokenUrl("moodlemobile", "https://other.ac.il", "77"));
    expect(signedFor(d!.signature, "https://moodle.ac.il", "77")).toBe(false);
    expect(signedFor(decodeTokenUrl(tokenUrl("moodlemobile", "https://moodle.ac.il", "78"))!.signature, "https://moodle.ac.il", "77")).toBe(false);
  });
  it("reads forced custom schemes and refuses malformed tokens", () => {
    expect(decodeTokenUrl(tokenUrl("technionapp", "https://m.ac.il", "1"))!.token).toBe("abc123TOKEN");
    expect(decodeTokenUrl("https://example.com/")).toBeNull();
    expect(() => decodeTokenUrl(`moodlemobile://token=${Buffer.from("sig:::bad token!").toString("base64")}`)).toThrow("BAD_TOKEN_FORMAT");
  });
});

import { isAuthError, MoodleError as ME } from "../src/moodle/client";
describe("expired tokens", () => {
  it("treats token errors as expired, and permission or network errors as not", () => {
    expect(isAuthError(new ME("Invalid token - token not found", "invalidtoken"))).toBe(true);
    expect(isAuthError(new ME("Invalid token - token expired - check validuntil time for the token", "accessexception"))).toBe(true);
    expect(isAuthError(new ME("Access control exception", "accessexception"))).toBe(false);
    // A function switched off for the mobile service: the debuginfo mentions the token, but it is not expired.
    expect(isAuthError(new ME("Access control exception", "accessexception", "Access to the function mod_assign_get_assignments() is not allowed. The service linked to the user token does not contain the function."))).toBe(false);
    expect(isAuthError(new ME("CORS_OR_NETWORK", "cors"))).toBe(false);
    expect(isAuthError(new Error("x"))).toBe(false);
  });
});

import { scrub } from "../src/diag/debugLog";
describe("anonymous debug log", () => {
  it("removes tokens, keys and emails", () => {
    const raw = 'POST server.php?wstoken=0123456789abcdef0123456789abcdef&wsfunction=x {"token":"abc","apiKey":"sk-ant-api03-SECRETSECRET"} key=AIzaSyA1234567890abcdefghijk dor@campus.technion.ac.il nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
    const out = scrub(raw);
    for (const secret of ["0123456789abcdef0123456789abcdef", "sk-ant", "AIzaSy", "dor@campus", "nsec1q", '"token":"abc"']) expect(out, secret).not.toContain(secret);
    expect(out).toContain("wsfunction=x");
  });

  it("removes sessions, user ids, auth headers and passwords from network errors", () => {
    const err = new Error('TypeError: fetch failed POST https://moodle.example.ac.il/login/token.php username=dor&password=Hunter2!x&service=moodle_mobile_app '
      + 'sesskey=AbC123xYz userid=4242 Cookie: MoodleSession=deadbeefcafe; other=1\nAuthorization: Bearer eyJhbGciOi.short.tok '
      + '{"userid":4242,"fullname":"Dor G","email":"a@b.co","password":"pw"} contact dor.gilad@gmail.com');
    const out = scrub(`${err.name}: ${err.message}`);
    for (const leak of ["Hunter2", "AbC123xYz", "4242", "deadbeefcafe", "eyJhbGciOi", "Dor G", "a@b.co", '"pw"', "dor.gilad", "username=dor"]) expect(out, leak).not.toContain(leak);
    expect(out).toContain("service=moodle_mobile_app");
    expect(out).toContain("moodle.example.ac.il");
  });
});

describe("vault recovery and migration", () => {
  it("upgrades a legacy vault on unlock without losing secrets", async () => {
    await vault.wipe();
    // Build a v1 vault by hand: the PIN-derived key encrypts secrets directly.
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const pinKey = await deriveKey("old-pin-123", salt);
    await setKV("vault.meta", { salt: b64.encode(salt), iterations: 310_000, check: await seal(pinKey, "havruta-ok") });
    await setKV("vault.secrets", { "moodle:x": await seal(pinKey, "TOKEN-ABC") });
    await expect(vault.unlock("nope-nope")).rejects.toThrow("BAD_PIN");
    await vault.unlock("old-pin-123");
    expect(await vault.get("moodle:x")).toBe("TOKEN-ABC");
    const meta = await getKV<{ v?: number; check?: unknown }>("vault.meta", {});
    expect(meta.v).toBe(2);
    vault.lock();
    await vault.unlock("old-pin-123");
    expect(await vault.get("moodle:x")).toBe("TOKEN-ABC");
  });

  it("opens with the recovery key, sets a new PIN, and keeps everything", async () => {
    await vault.wipe();
    await vault.create("first-pin-1");
    await vault.set("llm:anthropic", "sk-ant-keep");
    const code = await vault.createRecoveryKey();
    expect(code).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){4}$/);
    expect(JSON.stringify(await getKV("vault.meta", {}))).not.toContain(code.replace(/-/g, ""));
    vault.lock();
    await expect(vault.recover("AAAAA-BBBBB-CCCCC-DDDDD-EEEEE", "new-pin-22")).rejects.toThrow("BAD_RECOVERY");
    await vault.recover(code.toLowerCase().replace(/-/g, " "), "new-pin-22"); // typed loosely
    expect(await vault.get("llm:anthropic")).toBe("sk-ant-keep");
    vault.lock();
    await expect(vault.unlock("first-pin-1")).rejects.toThrow("BAD_PIN");
    await vault.unlock("new-pin-22");
    expect(await vault.get("llm:anthropic")).toBe("sk-ant-keep");
    vault.lock();
    await vault.recover(code, "third-pin-3"); // the recovery key keeps working
    expect(await vault.get("llm:anthropic")).toBe("sk-ant-keep");
  }, 20_000); // eight slow key derivations
});

describe("copy-the-app-link login", () => {
  it("accepts only a link Moodle signed for this request", async () => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const { startLinkLogin, readAppLink, pendingLinkLogin, looksLikeAppLink } = await import("../src/moodle/linkLogin");
    const url = new URL(startLinkLogin("https://mw26.haifa.ac.il/"));
    expect(url.pathname).toBe("/admin/tool/mobile/launch.php");
    expect(url.searchParams.get("confirmed")).toBe("1");
    const passport = url.searchParams.get("passport")!;
    const link = (site: string, pp: string) =>
      `moodlemobile://token=${Buffer.from(`${createHash("md5").update(site + pp).digest("hex")}:::abcdef123456TOKEN`).toString("base64")}`;
    expect(looksLikeAppLink(" " + link("https://mw26.haifa.ac.il", passport))).toBe(true);
    expect(readAppLink(link("https://mw26.haifa.ac.il", passport))).toEqual({ siteUrl: "https://mw26.haifa.ac.il", token: "abcdef123456TOKEN" });
    expect(() => readAppLink(link("https://mw26.haifa.ac.il", "other"))).toThrow("WRONG_SITE");
    expect(() => readAppLink("hello")).toThrow("BAD_LINK");
    expect(() => readAppLink(link("https://mw26.haifa.ac.il", passport), null)).toThrow("NO_PENDING");
    expect(pendingLinkLogin()?.passport).toBe(passport);
  });
});

describe("copy-the-app-link login at a site with a path (Tel Aviv)", () => {
  it("finds the link inside a highlight link, surrounding text or an encoded form", async () => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const { startLinkLogin, readAppLink, looksLikeAppLink, extractAppLink } = await import("../src/moodle/linkLogin");
    const site = "https://moodle.tau.ac.il/2026";
    const launch = new URL(startLinkLogin(site + "/"));
    expect(launch.pathname).toBe("/2026/admin/tool/mobile/launch.php");
    const passport = launch.searchParams.get("passport")!;
    // A token whose base64 holds "+" and "/" and ends with "=" padding.
    const b64 = Buffer.from(`${createHash("md5").update(site + passport).digest("hex")}:::abcdef123456TOKEN:::pv>>?~`).toString("base64");
    const app = `moodlemobile://token=${b64}`;
    const want = { siteUrl: site, token: "abcdef123456TOKEN" };
    // Chrome "Copy link to highlight": the page address with the link encoded in the text fragment ("-" becomes %2D).
    const highlight = `${launch.href}#:~:text=${encodeURIComponent(app).replace(/-/g, "%2D")}`;
    expect(looksLikeAppLink(highlight)).toBe(true);
    expect(readAppLink(highlight).token).toBe("abcdef123456TOKEN");
    // The link's text copied with the words around it.
    expect(readAppLink(`Click here to launch the app\n${app}\n`)).toEqual({ ...want, token: "abcdef123456TOKEN" });
    // An href with the padding encoded.
    expect(readAppLink(app.replace(/=+$/, (p) => "%3D".repeat(p.length)))).toEqual(want);
    expect(extractAppLink("https://moodle.tau.ac.il/2026/my/")).toBeNull();
    expect(extractAppLink("%E0%A4%A")).toBeNull();
  });
});

describe("phone pairing", () => {
  it("opens only with the right code and before it expires", async () => {
    const { makePairLink, openPairLink, newPairCode } = await import("../src/moodle/pairing");
    const code = newPairCode();
    expect(code).toMatch(/^\d{6}$/);
    const link = await makePairLink([{ institutionId: "il-haifa", siteUrl: "https://mw26.haifa.ac.il", token: "abcTOKEN123" }], code, "https://havruta-app.github.io/#/settings", 1000);
    expect(link.startsWith("https://havruta-app.github.io/#pair=")).toBe(true);
    expect(link).not.toContain("abcTOKEN123");
    expect(link).not.toContain("haifa");
    const blob = link.split("#pair=")[1];
    const b = await openPairLink(blob, code, 2000);
    expect(b.accounts).toEqual([{ institutionId: "il-haifa", siteUrl: "https://mw26.haifa.ac.il", token: "abcTOKEN123" }]);
    expect(b.nonce).toMatch(/^[\w-]{20,}$/);
    expect(b.keys).toBeUndefined();
    const wrong = code === "000000" ? "111111" : "000000";
    await expect(openPairLink(blob, wrong, 2000)).rejects.toThrow("BAD_CODE");
    await expect(openPairLink(blob, code, 1000 + 2 * 60 * 1000 + 1)).rejects.toThrow("EXPIRED");
  }, 20000);

  it("carries chosen extras, refuses a second import, and the phone applies only allowed keys", async () => {
    const { makePairLink, openPairLink, claimPairNonce, applyExtras, describeBundle, storePairLink, pendingPair, capturePairLink } = await import("../src/moodle/pairing");
    await vault.wipe(); await vault.create("phone-pin-1");
    const link = await makePairLink([], "123456", "https://havruta-app.github.io/", 1000, {
      prefs: { kv: { "settings.displayName": "נועה", "vault.secrets": "EVIL", "settings.proxyUrl": "https://p.example.dev" }, lang: "en" },
      groups: { list: [{ id: "g9", name: "G", courseHash: "h", key: "k", createdAt: 1 }], nostrSk: "ab".repeat(32) },
      keys: { "llm:anthropic": "sk-ant-x", "moodle:secret": "nope" },
    });
    const b = await openPairLink(link.split("#pair=")[1], "123456", 2000);
    expect(describeBundle(b)).toMatchObject({ groups: 1, nostr: true, keys: ["anthropic"] });
    await claimPairNonce(b.nonce, b.exp, 2000);
    await expect(claimPairNonce(b.nonce, b.exp, 3000)).rejects.toThrow("REPLAYED");
    await applyExtras(b);
    expect(await getKV("settings.displayName", "")).toBe("נועה");
    expect(await getKV("vault.secrets", null)).not.toBe("EVIL");
    expect(await vault.get("llm:anthropic")).toBe("sk-ant-x");
    expect(await vault.get("moodle:secret")).toBeNull();
    expect(await vault.get("nostr:sk")).toBe("ab".repeat(32));
    expect(await db.groups.get("g9")).toBeTruthy();
    // a pasted link is kept for the tab like a scanned one
    const store = new Map<string, string>();
    (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
    expect(storePairLink("see " + link)).toBe(true);
    expect(pendingPair()?.blob).toBe(link.split("#pair=")[1]);
    expect(storePairLink("https://example.com/#join=x")).toBe(false);
    // the fragment is removed from the address before anything async runs
    let replaced = "";
    (globalThis as { location?: unknown }).location = { hash: "#pair=" + link.split("#pair=")[1], pathname: "/", search: "" };
    (globalThis as { history?: unknown }).history = { replaceState: (_a: unknown, _b: string, url: string) => { replaced = url; } };
    expect(capturePairLink()).toBe(true);
    expect(replaced).not.toContain("pair=");
  }, 30000);
});

describe("SSO return address", () => {
  it("wraps launch.php in the SSO login when the site needs it", async () => {
    const { startLinkLogin } = await import("../src/moodle/linkLogin");
    const u = new URL(startLinkLogin("https://mw25.haifa.ac.il", "/auth/saml2/login.php?passive=off&wants="));
    expect(u.pathname).toBe("/auth/saml2/login.php");
    const wants = new URL(u.searchParams.get("wants")!);
    expect(wants.origin + wants.pathname).toBe("https://mw25.haifa.ac.il/admin/tool/mobile/launch.php");
    expect(wants.searchParams.get("confirmed")).toBe("1");
  });
});

describe("yearly addresses", () => {
  it("fills both short and full academic years", async () => {
    const { resolveBaseUrl } = await import("../src/moodle/institutions");
    expect(resolveBaseUrl({ baseUrl: "https://moodle.tau.ac.il/{yyyy}" }, "26")).toBe("https://moodle.tau.ac.il/2026");
    expect(resolveBaseUrl({ baseUrl: "https://moodle{yy}.technion.ac.il" }, "26")).toBe("https://moodle26.technion.ac.il");
  });
});

describe("extension version", () => {
  it("site constant matches the shipped manifest, and older versions are flagged", async () => {
    const { LATEST_EXTENSION, extensionOutdated } = await import("../src/moodle/extension");
    const fs = await import("node:fs");
    expect(JSON.parse(fs.readFileSync("extension/manifest.json", "utf8")).version).toBe(LATEST_EXTENSION);
    expect(extensionOutdated("0.4.9", "0.5.0")).toBe(true);
    expect(extensionOutdated("0.5.0", "0.5.0")).toBe(false);
    expect(extensionOutdated("0.10.0", "0.5.0")).toBe(false);
    expect(extensionOutdated(null)).toBe(false);
  });
});
