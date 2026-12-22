import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { contrast, EXTRA_TONES, isTone, keyOfCode, planTones, setCourseTones, toneOf, TONES, toneVars, type Tone } from "../src/components/ui/palette";
import { COLORS_KEY, setCourseColor } from "../src/courses/prefs";
import { getKV } from "../src/db/db";
import { cleanCard, getProfile, setProfile, STATUS_MAX } from "../src/profile";

const cs = [{ courseHash: "h1", fullname: "חדו״א", courseCode: "01040018", semester: "2026a" }, { courseHash: "h2", fullname: "אלגברה", courseCode: "104166" }, { courseHash: "", fullname: "אישי" }];
afterEach(() => setCourseTones([]));

describe("a color the student chose", () => {
  it("shows by course, name and every way its code is written, and leaves the others alone", () => {
    setCourseTones(cs); const before = [toneOf("h2"), toneOf("אישי")];
    setCourseTones(cs, { h1: "pink" });
    for (const k of ["h1", "חדו״א", "01040018", "104018"]) expect(toneOf(k), k).toBe("pink");
    expect(planTones(["104018", "1"]).get("104018")).toBe("pink");
    expect([toneOf("h2"), toneOf("אישי")]).toEqual(before);
    expect(keyOfCode("104018")).toBe("h1"); expect(keyOfCode("777777")).toBe("777777");
  });
  it("chosen in the timetable first, it stays when the Moodle course arrives", () => {
    setCourseTones([], { "104166": "lime" }); expect(planTones(["104166"]).get("104166")).toBe("lime");
    setCourseTones(cs, { "104166": "lime" }); expect(toneOf("h2")).toBe("lime");
  });
  it("ignores anything that is not a color", () => {
    for (const x of ["red;background:url(x)", "#12", "constructor", 5, null]) expect(isTone(x)).toBe(false);
    setCourseTones(cs, { h1: "url(x)" as Tone }); expect(TONES).toContain(toneOf("h1"));
  });
  it("is readable in light and dark, whatever was mixed", () => {
    for (const t of ["#ffffff", "#000000", "#ffff00", "#0000ff", "#7f7f7f", "#ff00ff"] as Tone[]) {
      const v = toneVars(t) as Record<string, string>, [, L, D] = v["--course-text"].match(/L,(#\w{6}).*D,(#\w{6})/)!, bg = v["--course-bg"].match(/L,(#\w{6})/)![1];
      expect(contrast(L, bg), t).toBeGreaterThanOrEqual(4.5);
      expect(contrast(D, "#131e33"), t).toBeGreaterThanOrEqual(4.5);
    }
    for (const t of EXTRA_TONES) { const v = toneVars(t) as Record<string, string>, g = (k: string) => v[k].match(/L,(#\w{6})/)![1]; expect(contrast(g("--course-text"), g("--course-bg")), t).toBeGreaterThanOrEqual(4.5); }
  });
  it("saves and goes back to automatic", async () => {
    await setCourseColor("h1", "orange"); expect(await getKV(COLORS_KEY, {})).toEqual({ h1: "orange" });
    await setCourseColor("h1", null); expect(await getKV(COLORS_KEY, {})).toEqual({});
  });
});

describe("profile card", () => {
  it("cleans what another browser sends", () => {
    expect(cleanCard({ status: "היי\u202e\n" + "א".repeat(200), photo: "https://x/y.jpg", icon: "<b>", tone: "x" })!.status!.length).toBe(STATUS_MAX);
    expect(cleanCard({ photo: "data:image/svg+xml;base64,AAAA" })).toBeNull();
    expect(cleanCard({ photo: "data:image/jpeg;base64," + "A".repeat(50_000) })).toBeNull();
    expect(cleanCard({ photo: "data:image/jpeg;base64,/9j/AAA=", icon: "sun", tone: "mint", nick: "secret" })).toEqual({ photo: "data:image/jpeg;base64,/9j/AAA=", icon: "sun", tone: "mint" });
    for (const x of [null, 3, "a", []]) expect(cleanCard(x)).toBeNull();
  });
  it("keeps only what is filled", async () => {
    await setProfile({ nick: "דג", status: "", share: false }); await setProfile({ icon: "sun" });
    expect(await getProfile()).toEqual({ nick: "דג", icon: "sun" });
  });
});
