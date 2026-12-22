import { failures, initShots, launch } from "./lib.mjs";
import { families } from "./shots.mjs";
/** Runs the screen recipes, a few at a time. */
export async function capture(only) {
  initShots(); const b = await launch(); const q = Object.entries(families).filter(([k]) => !only || only.includes(k));
  await Promise.all([0, 1, 2].map(async () => { for (let f; (f = q.shift()); ) await f[1](b).catch((e) => failures.push(`${f[0]}: ${e.message.split("\n")[0]}`)); }));
  await b.close(); for (const f of failures) console.log("  !", f); return failures.length;
}
if (import.meta.url === `file://${process.argv[1]}`) { const n = await capture(process.argv[2]?.split(",")); console.log(n ? `${n} steps failed` : "all screens captured"); }
