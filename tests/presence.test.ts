import { describe, expect, it } from "vitest";
import { byPerson, Sessions } from "../src/social/presence";

const hi = (from: string, ts: number, since: number, dev = "d1", who = "w1") => ({ from, ts, since, dev, who });
describe("who is in the room", () => {
  it("a device that comes in again takes the place of its old entries", () => {
    const s = new Sessions();
    s.hello(hi("a", 100, 90)); 
    expect(s.hello(hi("b", 201, 200))).toEqual({ ok: true, replaced: ["a"] });
    expect(s.late({ from: "a", ts: 100 })).toBe(true); // an old message on its way
    expect(s.late({ from: "a", ts: 300 })).toBe(false); // it was a second open tab after all
  });
  it("an old greeting that arrives after the new one is not a person", () => {
    const s = new Sessions();
    s.hello(hi("b", 201, 200));
    expect(s.hello(hi("a", 100, 90)).ok).toBe(false);
  });
  it("whoever left stays gone when relays repeat what they said before", () => {
    const s = new Sessions();
    s.end("a", 500);
    expect(s.late({ from: "a", ts: 480 })).toBe(true);
    expect(s.late({ from: "a", ts: 600 })).toBe(false);
  });
  it("different devices are never mixed up, and versions that don't say who they are stay as before", () => {
    const s = new Sessions();
    s.hello(hi("a", 100, 90)); 
    expect(s.hello(hi("b", 201, 200, "d2"))).toEqual({ ok: true, replaced: [] });
    expect(s.hello({ from: "c", ts: 5 })).toEqual({ ok: true, replaced: [] });
    expect(s.hello({ from: "e", ts: 6 })).toEqual({ ok: true, replaced: [] });
  });
  it("counts people, not devices", () => {
    const r = byPerson([{ id: "1", who: "me" }, { id: "2", who: "x" }, { id: "3", who: "x" }, { id: "4" }, { id: "5" }], "me");
    expect([r.mine.length, r.others.map((p) => p.sessions.length)]).toEqual([1, [2, 1, 1]]);
  });
});
