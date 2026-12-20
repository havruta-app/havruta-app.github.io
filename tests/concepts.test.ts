import { describe, expect, it } from "vitest";
import { conceptGraph, layout, localCards } from "../src/notes/concepts";

describe("localCards", () => {
  it("reads cloze, definitions and Q/A, skips code", () => {
    const body = [
      "- {{c1::Fourier}} transform of a delta is {{c2::1}}",
      "Entropy :: average information of a source",
      "ש: מהו קצב נייקוויסט?",
      "ת: פעמיים התדר המקסימלי",
      "```",
      "x :: y",
      "```",
      "plain line",
    ].join("\n");
    const c = localCards(body, "Signals");
    expect(c).toHaveLength(4);
    expect(c[2]).toMatchObject({ front: "Entropy", back: "average information of a source", source: "Signals" });
    expect(c[3].back).toBe("פעמיים התדר המקסימלי");
  });
});

describe("conceptGraph", () => {
  const notes = [
    { id: "1", title: "Fourier", body: "see [[Sampling]]", tags: ["exam"], unit: "Week 1" },
    { id: "2", title: "Sampling", body: "", tags: ["exam"], unit: "Week 2" },
    { id: "3", title: "Lonely", body: "[[missing]]", tags: ["solo"] },
  ];
  it("links notes, units, shared tags and unit order", () => {
    const g = conceptGraph(notes, ["Week 1", "Week 2"]);
    expect(g.nodes.map((n) => n.id).sort()).toEqual(["n:1", "n:2", "n:3", "t:exam", "u:week 1", "u:week 2"]);
    expect(g.edges.filter((e) => e.kind === "link")).toHaveLength(1);
    expect(g.edges.some((e) => e.kind === "next" && e.a === "u:week 1" && e.b === "u:week 2")).toBe(true);
  });
  it("lays out inside the box, the same every time", () => {
    const g = conceptGraph(notes);
    const a = layout(g, 400, 300), b = layout(g, 400, 300);
    expect(a).toEqual(b);
    for (const p of Object.values(a)) { expect(p.x).toBeGreaterThanOrEqual(40); expect(p.y).toBeLessThanOrEqual(276); }
  });
});
