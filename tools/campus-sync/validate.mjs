/** The last gate before a commit: every published campus file is whole and valid. Exits 1 otherwise. */
import { existsSync, readFileSync } from "node:fs";
import { selectorsOk } from "../../extension/portals.js";
import { CAMPUSES } from "./run.mjs";
import { checkHistograms, checkStaff } from "./schema.mjs";

const root = new URL("../../public/campus-packs/", import.meta.url).pathname, json = (p) => JSON.parse(readFileSync(root + p, "utf8"));
const m = json("manifest.json");
if (m.v !== 1) throw new Error("manifest version");
for (const id of CAMPUSES) {
  if (!["ok", "stale", "failed", "no-source"].includes(m.packs[id]?.status)) throw new Error(`manifest: ${id}`);
  if (existsSync(`${root}${id}/histograms.json`)) console.log(`${id}: ${checkHistograms(json(`${id}/histograms.json`), id)} rows ok`);
}
for (const id of CAMPUSES) if (existsSync(`${root}${id}/staff.json`)) checkStaff(json(`${id}/staff.json`), id);
if (!selectorsOk(json("selectors.json"))) throw new Error("selectors.json");
console.log("campus packs ok");
