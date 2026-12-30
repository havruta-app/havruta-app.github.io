import { describe, expect, it } from "vitest";
import { institutionAt } from "../src/moodle/institutions";

describe("whose site an address is", () => {
  const at = (picked: string, url: string) => institutionAt(picked, url)?.id;
  it("never keeps the picked institution for another college's address", () => {
    expect(at("il-haifa", "https://moodle27.braude.ac.il")).toBe("il-braude");
    expect(at("il-haifa", "https://moodle.ruppin.ac.il")).toBeUndefined();
    expect(at("il-haifa", "https://lms.example.edu/moodle")).toBeUndefined();
  });
  it("keeps it for another year or another site under its domain", () => {
    expect(at("il-haifa", "https://mw25.haifa.ac.il/")).toBe("il-haifa");
    expect(at("il-haifa", "https://moodle.haifa.ac.il")).toBe("il-haifa");
    expect(at("il-tau", "https://moodle.tau.ac.il/2025")).toBe("il-tau");
    expect(at("il-bgu", "https://moodle.bgu.ac.il/moodle")).toBe("il-bgu");
    expect(at("il-braude", "https://moodle25.braude.ac.il/")).toBe("il-braude");
  });
  it("finds a known institution from a typed address, and waits for a whole one", () => {
    expect(at("custom", "https://moodle27.braude.ac.il/")).toBe("il-braude");
    expect(at("il-haifa", "https://")).toBe("il-haifa");
    expect(at("custom", "https://")).toBeUndefined();
  });
});

describe("an institution with no address of its own", () => {
  it("keeps what is typed, unless another institution owns it", () => {
    expect(institutionAt("il-ariel", "https://moodlearn.ariel.ac.il")?.id).toBe("il-ariel");
    expect(institutionAt("il-ariel", "https://moodle.braude.ac.il")?.id).toBe("il-braude");
  });
});
