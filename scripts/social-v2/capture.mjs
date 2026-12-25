// node scripts/social-v2/capture.mjs --stills[=grades,map] --clips[=home,chat]
import "./env.mjs";
const arg = (k) => { const a = process.argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a && (a.split("=")[1]?.split(",") ?? true); };
const run = async (families, want, launch, failures, width) => {
  const jobs = Object.keys(families).filter((k) => want === true || want.includes(k)), b = await launch();
  await Promise.all(Array.from({ length: width }, async () => { for (let k; (k = jobs.shift()); ) { const t = Date.now(); await families[k](b).catch((e) => failures.push(`${k}: ${e.message.split("\n").slice(0, 2).join(" ")}`)); console.log(k, Math.round((Date.now() - t) / 1000) + "s"); } }));
  await b.close(); if (failures.length) console.log("FAILED\n" + failures.join("\n"));
};
const s = arg("stills"), c = arg("clips");
if (s) { const L = await import("../carousels/lib.mjs"); L.initShots(); await run((await import("./shots.mjs")).families, s, L.launch, L.failures, 3); }
if (c) { const L = await import("../reels-factory/lib.mjs"); await run((await import("./clips.mjs")).families, c, L.launch, L.failures, 2); }
