/**
 * Do the Moodle addresses in src/moodle/institutions.ts answer, and do they give apps a key?
 * Run: npm run check:institutions [-- --json] [-- il-huji il-biu]
 *
 * The check itself is campus-sync/institutions.mjs, which also runs every week (campus-health-canary.yml, with a manual
 * button) and opens an issue after two bad weeks. This only prints; it never changes the list: a site that doesn't answer
 * a cloud server often works fine for students.
 */
import { checkInstitutions } from "./campus-sync/institutions.mjs";
import { INSTITUTIONS } from "../src/moodle/institutions.ts";

export const CLASS = { app: "token-ready", browser: "session-mode", broken: "unreachable", unclear: "unclear" };
const args = process.argv.slice(2), only = args.filter((a) => !a.startsWith("--"));
const { rows } = await checkInstitutions({ list: only.length ? INSTITUTIONS.filter((i) => only.includes(i.id)) : INSTITUTIONS });
const out = rows.map((r) => ({ id: r.id, url: r.url, verified: r.verified, result: CLASS[r.state], why: r.why }));
if (args.includes("--json")) console.log(JSON.stringify(out, null, 2));
else {
  for (const r of out) console.log(`${r.result.padEnd(13)} ${r.verified ? "confirmed" : "guess    "} ${r.id.padEnd(18)} ${r.url}${r.why ? ` (${r.why})` : ""}`);
  console.log(Object.values(CLASS).map((c) => `${c}: ${out.filter((r) => r.result === c).length}`).join(" · "));
}
