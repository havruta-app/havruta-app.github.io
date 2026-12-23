import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("the demo data has no links to video sites", () => {
  expect(readFileSync("src/demo/seed.ts", "utf8")).not.toMatch(/youtube|youtu\.be|vimeo/i);
});
