import { describe, expect, it } from "vitest";
import he from "../src/i18n/he.json";
import en from "../src/i18n/en.json";
import { TOUR_STEPS, placeCard, stepsFor, topicsOf } from "../src/tour/steps";

describe("guided tour", () => {
  it("every stop has a title and body in both languages", () => {
    for (const d of [he, en] as Record<string, any>[]) for (const s of [...TOUR_STEPS, ...stepsFor(true, false), ...stepsFor(false, false)]) {
      expect(d.tour[s.id]?.title, s.id).toBeTruthy();
      expect(d.tour[s.id]?.body, s.id).toBeTruthy();
    }
  });
  it("a new Havruta gets a short tour that ends with connecting courses", () => {
    expect(stepsFor(false, false).map((s) => s.id)).toEqual(["welcome", "calendar", "schedule", "scheduleModes", "scheduleResult", "groups", "groupInside", "mail", "mailForward", "cards", "tools", "assistant", "doneNew"]);
    expect(stepsFor(true, false).at(-1)!.id).toBe("doneReal");
    expect(stepsFor(true, true)).toEqual(TOUR_STEPS);
  });
  it("places the card below a small target, above one near the bottom, beside a tall one", () => {
    expect(placeCard({ top: 100, bottom: 150, left: 500, width: 200 }, 1280, 860, 350, 220).side).toBe("below");
    expect(placeCard({ top: 600, bottom: 700, left: 500, width: 200 }, 1280, 860, 350, 220).side).toBe("above");
    const tall = placeCard({ top: 150, bottom: 710, left: 520, width: 496 }, 1280, 860, 350, 220);
    expect(tall.side).toBe("left");
    expect(tall.left + 350).toBeLessThanOrEqual(520);
  });
  it("keeps the card on screen", () => {
    const p = placeCard({ top: 10, bottom: 40, left: 1250, width: 30 }, 1280, 860, 350, 220);
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + 350).toBeLessThanOrEqual(1268);
  });

  it("keeps the stops of a topic together, and every topic has a name", () => {
    for (const steps of [stepsFor(true, true), stepsFor(true, false), stepsFor(false, false)]) {
      const topics = topicsOf(steps);
      expect(new Set(topics.map((x) => x.id)).size).toBe(topics.length);
      expect(topics.reduce((n, x) => n + x.count, 0)).toBe(steps.filter((x) => x.topic).length);
      for (const x of topics) for (const d of [he, en]) expect((d.tour.topic as Record<string, string>)[x.id]).toBeTruthy();
    }
  });
});
