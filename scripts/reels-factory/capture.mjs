// node scripts/reels-factory/capture.mjs [family,family]   records the app (needs the dev server on 5173)
import { failures, launch } from "./lib.mjs";
import { failures as f2 } from "../carousels/lib.mjs";
import { families } from "./clips.mjs";
export async function capture(only) { const list = Object.keys(families).filter((k) => !only?.length || only.includes(k)); const b = await launch();
  await Promise.all([0, 1].map(async () => { for (let k; (k = list.shift()); ) await families[k](b).catch((e) => failures.push(`${k}: ${String(e.message).split("\n").slice(0, 3).join(" ")}`)); })); await b.close(); return [...failures, ...f2]; }
if (process.argv[1].endsWith("capture.mjs")) { const f = await capture(process.argv[2]?.split(",")); console.log(f.length ? f.join("\n") : "all clips recorded"); }
