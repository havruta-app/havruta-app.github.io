// Help articles and tour stops point at elements by data-tour anchor or Settings section id.
// If a screen is reworked and an anchor disappears, the "Show me" button and the tour silently stop working: catch that here.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KB } from "../src/help/kb";
import { TOUR_STEPS } from "../src/tour/steps";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
}
const src = files("src").map((f) => readFileSync(f, "utf8")).join("\n");
// Literal anchors, plus the ones passed as props (tour="deadlines") and chosen in an expression (… ? "mynotes" : …).
const anchors = new Set([
  ...[...src.matchAll(/data-tour="([a-z0-9-]+)"/g)].map((m) => m[1]),
  ...[...src.matchAll(/\btour="([a-z0-9-]+)"/g)].map((m) => m[1]),
  ...[...src.matchAll(/data-tour=\{[^}]*?"([a-z0-9-]+)"/g)].map((m) => m[1]),
]);
const settingsIds = new Set([
  ...[...src.matchAll(/id="(set-[a-z0-9-]+)"/g)].map((m) => m[1]),
  ...[...readFileSync("src/pages/SettingsPage.tsx", "utf8").matchAll(/\{ id: "([a-z0-9]+)", icon/g)].map((m) => `set-${m[1]}`),
]);

describe("anchors", () => {
  it("every help article target exists", () => {
    const missing = KB.filter((a) => a.target && !(a.target.startsWith("set-") ? settingsIds : anchors).has(a.target)).map((a) => `${a.id} → ${a.target}`);
    expect(missing).toEqual([]);
  });
  it("every tour stop target exists", () => {
    const missing = TOUR_STEPS.map((s) => (s as { target?: string }).target).filter((t): t is string => !!t && !anchors.has(t));
    expect(missing).toEqual([]);
  });
  it("help routes are real pages", () => {
    // The pages App.tsx routes (route[0] === "…"), plus the dashboard at "#/".
    const app = readFileSync("src/App.tsx", "utf8");
    const pages = ["", ...[...app.matchAll(/route\[0\] === "([a-z-]+)"/g)].map((m) => m[1])];
    expect(pages.length).toBeGreaterThan(10);
    const bad = KB.filter((a) => a.route && !pages.includes(a.route.replace(/^#\//, "").split(/[/?]/)[0])).map((a) => `${a.id} → ${a.route}`);
    expect(bad).toEqual([]);
  });
});
