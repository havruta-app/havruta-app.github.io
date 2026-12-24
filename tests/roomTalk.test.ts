// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, isDeviceLocalKey, type Group } from "../src/db/db";
import { edit, emptyDoc, merge, sanitizeDoc, toText } from "../src/social/blockdoc";
import { talkKey } from "../src/social/boardKey";
import { cleanLines, keepTalk, keptLines, mergeChat, talkParts, tidyDoc, KEEP_DAYS, type Talk } from "../src/social/roomTalk";
import { StudyRoom } from "../src/social/rtc";

vi.stubGlobal("MediaStream", class {});
const G = { id: "g1", name: "g", courseHash: "c", key: "k", createdAt: 1 } as unknown as Group;
const room = (name = "א") => new StudyRoom({ send: async () => {}, listen: () => () => {} }, name);
const none = { watchTalk: async () => () => {}, shareTalk: async () => {} };
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe("the live room's notes and chat between visits", () => {
  beforeEach(async () => { await db.kv.clear(); await db.groups.put(G); });
  it("are there next time on this device, with my lines still mine", async () => {
    const a = room(), stop = await keepTalk(a, G, none);
    a.setNotes("שורה אחת\nשורה שתיים"); a.sendChat("שלום"); stop(); await wait();
    const b = room(); (await keepTalk(b, G, none))();
    expect(b.notes.text).toBe("שורה אחת\nשורה שתיים");
    expect(b.chat.map((c) => [c.text, c.mine])).toEqual([["שלום", true]]);
    expect(isDeviceLocalKey(talkKey("g1"))).toBe(true);
  });
  it("reach another device through the kept copies, also in the middle of the visit", async () => {
    let push: (t: Talk) => void = () => {};
    const b = room("ב"), stop = await keepTalk(b, G, { ...none, watchTalk: async (_g, on) => { push = on; return () => {}; } });
    const a = room(); a.setNotes("מ-א"); a.sendChat("ראשון");
    b.setNotes("מ-ב"); b.sendChat("שני");
    for (const p of [...talkParts(a), ...talkParts(a)]) push(p);
    expect(b.notes.text.split("\n").sort()).toEqual(["מ-א", "מ-ב"]);
    expect(b.chat.map((c) => c.text).sort()).toEqual(["ראשון", "שני"]);
    stop();
  });
  it("send again what did not go out", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const shareTalk = vi.fn(async () => { throw new Error("NOT_SENT"); });
    const a = room(), stop = await keepTalk(a, G, { ...none, shareTalk });
    a.sendChat("x"); vi.advanceTimersByTime(3000); vi.useRealTimers(); await wait();
    expect(shareTalk).toHaveBeenCalledTimes(1);
    stop(); await wait();
    expect(shareTalk).toHaveBeenCalledTimes(2);
  });
  it("split into parts that add up to the same text, whatever the order", () => {
    const a = room(); a.setNotes(Array.from({ length: 300 }, (_, i) => `${i} ${"מילה ".repeat(40)}`).join("\n"));
    const parts = talkParts(a), b = room();
    expect(parts.length).toBeGreaterThan(1);
    for (const p of [...parts].reverse()) b.addTalk(JSON.parse(JSON.stringify(p)));
    expect(b.notes.text).toBe(a.notes.text);
  });
  it("drop malformed and old lines, and the text of deleted lines", () => {
    expect(cleanLines([null, { id: 1 }, { id: "a", text: "ok", ts: 5, name: 7 }, { id: "b", text: "x", ts: NaN }])).toEqual([{ id: "a", text: "ok", ts: 5, name: "" }]);
    const old = { id: "o", from: "", name: "", text: "old", ts: Date.now() - (KEEP_DAYS + 1) * 86400_000, mine: false };
    expect(keptLines([old])).toEqual([]);
    expect(mergeChat([], [{ id: "2", name: "", text: "b", ts: 2 }, { id: "1", name: "", text: "a", ts: 1 }, { id: "1", name: "", text: "a", ts: 1 }]).map((c) => c.id)).toEqual(["1", "2"]);
    const d = edit(edit(emptyDoc(), "סוד\nנשאר", "p"), "נשאר", "p");
    expect(JSON.stringify(tidyDoc(d))).not.toContain("סוד");
    expect(toText(merge(d, sanitizeDoc(tidyDoc(d))!))).toBe("נשאר");
  });
});
