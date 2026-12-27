import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import { announcementEvent, mergeOpen, openRoom, readAnnouncement, type OpenGroup } from "../src/social/openGroups";
import type { Group } from "../src/db/db";

const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const course = "c".repeat(64);
const g: Group = { id: "g-1", name: "קבוצת לימוד מבני נתונים", courseHash: course, key, createdAt: 0 };

describe("open course groups", () => {
  it("announces a group that only the same course can read", async () => {
    const sk = generateSecretKey();
    const ev = await announcementEvent(g, true, sk, 1000);
    expect(ev.content).not.toContain(key); // sealed
    expect(ev.content).not.toContain("מבני");
    expect(ev.tags.find((t) => t[0] === "r")?.[1]).toBe(await openRoom(course));
    expect(ev.tags.flat()).not.toContain(course); // the course id itself is not on the relay
    const a = await readAnnouncement(ev, course);
    expect(a).toEqual({ id: "g-1", name: "קבוצת לימוד מבני נתונים", key, owner: getPublicKey(sk), at: 1000, closed: false });
    expect(await readAnnouncement(ev, "d".repeat(64))).toBeNull(); // another course
  });
  it("rejects tampered or mislabelled announcements", async () => {
    const sk = generateSecretKey();
    const ev = await announcementEvent(g, true, sk, 1000);
    expect(await readAnnouncement({ ...ev, content: ev.content.slice(0, -4) + "AAAA" }, course)).toBeNull();
    expect(await readAnnouncement({ ...ev, tags: ev.tags.map((t) => (t[0] === "d" ? ["d", "havruta-group:other"] : t)) }, course)).toBeNull();
  });
  it("keeps the newest per owner, and a closing notice removes the group", async () => {
    const sk = generateSecretKey(), other = generateSecretKey();
    const open1 = (await readAnnouncement(await announcementEvent(g, true, sk, 1000), course))!;
    const closed = (await readAnnouncement(await announcementEvent(g, false, sk, 2000), course))!;
    const fake = (await readAnnouncement(await announcementEvent(g, false, other, 3000), course))!;
    expect(closed.closed).toBe(true);
    let list: OpenGroup[] = mergeOpen([], open1);
    expect(list.map((x) => x.id)).toEqual(["g-1"]);
    list = mergeOpen(list, fake); // someone else cannot close my group
    expect(list).toHaveLength(1);
    list = mergeOpen(list, closed);
    expect(list).toEqual([]);
    const newer = { ...open1, at: 3000 };
    expect(mergeOpen([newer], open1)[0].at).toBe(3000); // an older copy does not replace a newer one
  });
});
