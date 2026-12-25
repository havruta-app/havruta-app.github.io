import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module of the extension
import * as ext from "../extension/webpush.js";
// @ts-expect-error plain JS module of the extension
import * as w from "../extension/watch.js";
import { newCode, readCode, showCode } from "../src/reminders/phonePush";

const un = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const UA = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
const vapid = async () => { const p = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]); const j = await crypto.subtle.exportKey("jwk", p.privateKey); return { pub: p.publicKey, key: { x: j.x!, y: j.y!, d: j.d! } }; };

describe("web push from the extension", () => {
  it("encrypts exactly like the standard's example (RFC 8291, appendix A)", async () => {
    const as = un("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
    const jwk = { kty: "EC", crv: "P-256", x: b64u(as.slice(1, 33)), y: b64u(as.slice(33)) }, curve = { name: "ECDH", namedCurve: "P-256" };
    const pair = { publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []), privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, true, ["deriveBits"]) };
    const out = await ext.encryptPush("When I grow up, I want to be a watermelon", { p256dh: UA, auth: AUTH }, { pair, salt: un("DGv6ra1nlYgDCS1FRnbzlw") });
    expect(b64u(out)).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });
  it("Firefox also asks for its data consent before the phone, other browsers must not", () => {
    const o = "https://fcm.googleapis.com/*";
    expect(ext.phoneAccess(o, ext.isFirefox({ getURL: () => "moz-extension://x/" }))).toEqual({ origins: [o], data_collection: ["websiteContent"] });
    expect(ext.phoneAccess(o, ext.isFirefox({ getURL: () => "chrome-extension://x/" }))).toEqual({ origins: [o] });
  });
  it("signs for the push service, and sends only to known push services", async () => {
    const v = await vapid(), phone = ext.cleanPhone({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: UA, auth: AUTH, vapid: v.key, extra: 1 })!;
    const [, t] = /t=([^,]+)/.exec(await ext.vapidHeader(phone, 1000))!, [h, b, sig] = t.split(".");
    expect(JSON.parse(atob(b)).aud).toBe("https://fcm.googleapis.com");
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, v.pub, un(sig), new TextEncoder().encode(`${h}.${b}`))).toBe(true);
    for (const endpoint of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x"]) expect(ext.cleanPhone({ endpoint, p256dh: UA, auth: AUTH, vapid: v.key })).toBeNull();
    let sent: RequestInit = {}; const reply = (status: number) => async (_: string, o: RequestInit) => { sent = o; return { ok: status < 300, status }; };
    expect(await ext.sendPush(phone, { title: "סודי" }, { fetchImpl: reply(201) })).toBe("ok"); expect(new TextDecoder().decode(sent.body as Uint8Array)).not.toContain("סודי");
    expect(await ext.sendPush(phone, {}, { fetchImpl: reply(410) })).toBe("gone"); expect(await ext.sendPush(phone, {}, { fetchImpl: reply(500) })).toBe("failed");
  });
  it("codes: twelve clear characters, forgiving when typed", () => {
    const c = newCode(); expect(readCode(showCode(c).toLowerCase())).toBe(c); expect(readCode("oooo-iiii-llll")).toBe("000011111111"); expect(readCode("abc")).toBeNull();
  });
});

describe("background check", () => {
  function setup(renew?: () => Promise<string | null>) {
    const area = () => { const s: Record<string, unknown> = {}; return { s, get: async (k: string) => ({ [k]: s[k] }), set: async (o: object) => void Object.assign(s, structuredClone(o)), remove: async (k: string) => void delete s[k] }; };
    const local = area(), session = area(), alarms = new Set<string>(), said: { title: string; body: string; route: string }[] = [], calls: string[] = [];
    const moodle = { items: [{ id: 1, itemtype: "mod", graderaw: 87, gradedategraded: 5 }, { id: 9, itemtype: "course", graderaw: 87 }] as object[], tasks: [{ id: 4, name: "HW 1" }], bad: "", dead: "", who: 3 };
    const fetchImpl = async (_: string, o: { body: URLSearchParams; credentials: string }) => {
      const fn = o.body.get("wsfunction")!; calls.push(fn); expect(o.credentials).toBe("omit");
      return { json: async () => (o.body.get("wstoken") === moodle.dead ? { exception: "x", errorcode: "accessexception" } : fn === "core_webservice_get_site_info" ? (moodle.bad === "invalidtoken" ? { exception: "x", errorcode: moodle.bad } : { userid: moodle.who }) : moodle.bad ? { exception: "x", errorcode: moodle.bad } : fn.startsWith("grade") ? { usergrades: [{ gradeitems: moodle.items }] } : { courses: [{ id: 7, assignments: moodle.tasks }] }) };
    };
    const chrome = { storage: { local, session }, alarms: { get: async (n: string) => (alarms.has(n) ? {} : undefined), create: async (n: string) => alarms.add(n), clear: async (n: string) => alarms.delete(n) } };
    let hour = 12; const now = () => new Date(2026, 11, 1, hour).getTime();
    return { local, session, alarms, said, calls, moodle, at: (h: number) => { hour = h; }, x: w.createWatch({ chrome, renew, fetchImpl, now, random: () => 0, announce: async (f: (typeof said)[0]) => void said.push(f) }) };
  }
  const token = "0123456789abcdef0123456789abcdef";
  const data = { sites: [{ site: "https://m.example/", token, userId: 3, courses: [{ id: 7, name: "Algo", route: "#/course/a%3A7" }] }], texts: { grade: "G", assign: "A", many: "M", manyBody: "{n} new", expired: "E", expiredBody: "e" } };

  it("is silent the first time, then tells of a new grade and assignment, once, without the grade", async () => {
    const t = setup(); await t.x.set(data); expect(await t.x.checkNow()).toBe(0); expect(t.said).toEqual([]);
    t.moodle.items.push({ id: 2, itemtype: "mod", graderaw: 93, gradedategraded: 8 }, { id: 3, itemtype: "mod", graderaw: null }, { id: 5, itemtype: "mod", graderaw: 50, gradeishidden: true }); t.moodle.tasks.push({ id: 5, name: "HW 2" });
    expect(await t.x.checkNow()).toBe(2); expect(await t.x.checkNow()).toBe(0);
    expect(t.said.map((f) => [f.title, f.body, f.route])).toEqual([["G", "Algo", "#/course/a%3A7?tab=grades"], ["A", "HW 2 · Algo", "#/course/a%3A7?tab=assignments"]]);
    expect(JSON.stringify([t.said, t.local.s])).not.toMatch(/93|87/); expect(JSON.stringify(t.local.s)).not.toContain(token);
  });
  it("many at once become one notice", async () => {
    const t = setup(); await t.x.set(data); await t.x.checkNow();
    t.moodle.tasks.push(...[11, 12, 13, 14].map((id) => ({ id, name: `x${id}` }))); await t.x.checkNow(); expect(t.said.map((f) => f.body)).toEqual(["4 new"]);
  });
  it("an expired key is said once and forgotten; other trouble is silent", async () => {
    const t = setup(); await t.x.set(data); t.moodle.bad = "accessexception"; await t.x.checkNow(); expect(t.said).toEqual([]);
    t.moodle.bad = "invalidtoken"; await t.x.checkNow(); await t.x.checkNow(); expect(t.said.map((f) => f.title)).toEqual(["E"]); expect(JSON.stringify(t.session.s)).not.toContain(token);
  });
  it("an ended key is replaced quietly with the next one, only for the same student", async () => {
    const next = "f".repeat(32), t = setup(async () => next); await t.x.set(data); await t.x.checkNow();
    t.moodle.dead = token; t.moodle.tasks.push({ id: 8, name: "HW 3" });
    expect(await t.x.checkNow()).toBe(1); expect(t.said.map((f) => f.title)).toEqual(["A"]);
    expect(JSON.stringify(t.session.s)).toContain(next); expect(JSON.stringify(t.session.s)).not.toContain(token);
    const other = setup(async () => next); await other.x.set(data); other.moodle.who = 99; other.moodle.dead = token;
    await other.x.checkNow(); expect(other.said.map((f) => f.title)).toEqual(["E"]); expect(JSON.stringify(other.session.s)).not.toContain(next);
  });
  it("rests at night, and leaves nothing when turned off", async () => {
    const t = setup(); await t.x.set(data); t.at(3); await t.x.tick(); expect(t.calls).toEqual([]); t.at(9); await t.x.tick(); expect(t.calls.length).toBe(2);
    await t.x.off(); expect([t.local.s, t.session.s, t.alarms.size]).toEqual([{}, {}, 0]);
  });
  it("takes only https sites and whole numbers", () => {
    expect(w.cleanWatch({ sites: [{ ...data.sites[0], site: "http://m.example" }, { ...data.sites[0], token: "a b" }, { ...data.sites[0], courses: [{ id: "7" }] }] }).sites).toEqual([]);
  });
});
