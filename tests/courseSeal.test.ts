import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { (globalThis as { WebSocket?: unknown }).WebSocket = class { close() {} send() {} }; }); // no real relays
import { finalizeEvent, generateSecretKey, getPublicKey, type Event } from "nostr-tools";
const out = vi.hoisted(() => ({ sent: [] as unknown[] }));
const me = generateSecretKey();
vi.mock("../src/crypto/vault", async (orig) => {
  const m = await orig<typeof import("../src/crypto/vault")>();
  return { ...m, vault: { ...m.vault, get: async () => [...me].map((b) => b.toString(16).padStart(2, "0")).join(""), set: async () => {} } };
});
vi.mock("../src/sync/outbox", async (orig) => ({ ...(await orig<object>()), enqueue: async (_: string, ev: unknown) => { out.sent.push(ev); } }));
import { db, type Course } from "../src/db/db";
import { canonicalCode, courseHash, courseKey } from "../src/crypto/hash";
import * as nostr from "../src/social/nostr";
import { openForCourse, sealForCourse } from "../src/social/courseSeal";
import { announcementEvent, readAnnouncement } from "../src/social/openGroups";

/** The student's app: one course, as moodle/sync.ts stores it. */
async function student(inst: string, shortname: string, semester: string, found?: string) {
  await Promise.all([db.accounts.clear(), db.courses.clear(), db.posts.clear()]);
  const own = canonicalCode(shortname), code = found ?? own, hash = await courseHash(inst, shortname, semester), key = await courseKey(inst, code);
  await db.accounts.put({ id: "a", institutionId: inst } as never);
  await db.courses.put({ id: "a:1", accountId: "a", moodleId: 1, shortname, fullname: "x", courseHash: hash, courseKey: key, courseCode: code, ...(code !== own ? { altKey: await courseKey(inst, own) } : {}) } as unknown as Course);
  return { courseHash: hash, courseKey: key };
}
const write = async (room: { courseHash: string; courseKey: string }) => { out.sent = []; await nostr.createPost({ ...room, kind: "question", title: "כותרת", body: "שאלה על עצים", tags: ["יחידה 3"], authorName: "דנה" }); return out.sent[0] as Event; };
const read = async (ev: Event) => { await nostr.ingest(ev, "x"); return (await db.posts.get(ev.id)); };
beforeEach(() => { out.sent = []; });

describe("a course's public feed", () => {
  it("carries no text, name or topic in the open, and a classmate reads it whole", async () => {
    const ev = await write(await student("il-huji", "67125-2026A", "2026A"));
    expect(JSON.stringify(ev)).not.toMatch(/עצים|כותרת|דנה|יחידה|67125/);
    await db.posts.clear();
    expect(await read(ev)).toMatchObject({ title: "כותרת", body: "שאלה על עצים", authorName: "דנה", tags: ["יחידה 3"], kind: "question" });
  });
  it("next year's students read it, also when only one side found the course's official number", async () => {
    const ev = await write(await student("il-huji", "67125-2026A", "2026A"));
    await student("il-huji", "67125-2027A", "2027A");
    expect((await read(ev))?.body).toBe("שאלה על עצים");
    const same = await write(await student("il-huji", "Algo 2026A", "2026A", "67125"));
    await student("il-huji", "Algo 2026A", "2026A");
    expect((await read(same))?.body).toBe("שאלה על עצים"); // a classmate whose app has not found the number
    await student("il-huji", "67125-2027A", "2027A");
    expect((await read(same))?.body).toBe("שאלה על עצים"); // another year, by the number
  });
  it("another course or institution can't open it, and the ids on the event are not enough", async () => {
    const room = await student("il-huji", "67125-2026A", "2026A"), ev = await write(room);
    await student("il-tau", "67125-2026A", "2026A");
    expect(await openForCourse(room, ev.content)).toBeNull();
    await db.courses.put({ id: "a:2", accountId: "a", shortname: "other", courseCode: "other", ...room } as never); // knows the ids, not the code
    expect(await openForCourse(room, ev.content)).toBeNull();
    expect(await read(ev)).toBeUndefined();
  });
  it("reads plain posts from earlier versions as before", async () => {
    const room = await student("il-huji", "67125-2026A", "2026A"), sk = generateSecretKey();
    const ev = finalizeEvent({ kind: 1, created_at: 1000, tags: [["t", "havruta-v1"], ["r", room.courseHash], ["unit", "u"], ["r", room.courseKey], ["ck", room.courseKey]], content: JSON.stringify({ body: "ישן", kind: "discussion" }) }, sk);
    expect(await read(ev)).toMatchObject({ body: "ישן", tags: ["u"], courseKey: room.courseKey });
  });
  it("without a course there is no key, and broken seals are dropped quietly", async () => {
    const room = await student("il-huji", "67125-2026A", "2026A");
    expect(await sealForCourse({ courseHash: "nope" }, "x")).toBeNull();
    for (const bad of ['{"hvs":1}', '{"hvs":1,"w":["a"],"c":"b"}', '{"hvs":1,"w":[1,null],"c":"x.y"}']) expect(await openForCourse(room, bad)).toBeNull();
  });
  it("an open group's key is no longer readable from the ids that posts carry", async () => {
    const room = await student("il-huji", "67125-2026A", "2026A"), sk = generateSecretKey();
    const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
    const ev = await announcementEvent({ id: "g", name: "קבוצה", key, courseHash: room.courseHash, createdAt: 0 }, true, sk, 1000);
    expect(await readAnnouncement(ev, room.courseHash)).toMatchObject({ key, name: "קבוצה", owner: getPublicKey(sk) });
    await db.courses.clear();
    expect(await readAnnouncement(ev, room.courseHash)).toBeNull();
  });
});
