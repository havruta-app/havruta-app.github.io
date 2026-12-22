// node scripts/reels-factory/qa.mjs : format, length and loudness of every video, plus contact sheets with the Instagram safe zones.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { OUT } from "./lib.mjs";
import { reels } from "./scripts.mjs";
const run = promisify(execFile), QA = path.join(OUT, "_qa"); fs.mkdirSync(QA, { recursive: true });
const jobs = reels.flatMap((r) => ["voiced", "clean"].map((k) => ({ r, k, f: path.join(OUT, `${r.n}-${r.slug}`, `reel-${r.n}-${r.slug}-${k}.mp4`) }))).filter((j) => fs.existsSync(j.f));
let bad = 0;
async function check({ r, k, f }) {
  const p = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", f])), v = p.streams.find((s) => s.codec_type === "video"), a = p.streams.find((s) => s.codec_type === "audio"), d = +p.format.duration;
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-i", f, "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"]), l = JSON.parse(stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1));
  const head = fs.readFileSync(f).subarray(0, 4096).includes("moov"), I = +l.input_i, TP = +l.input_tp;
  const why = [[v.width === 1080 && v.height === 1920, "size"], [v.codec_name === "h264" && v.pix_fmt === "yuv420p", "video codec"], [a?.codec_name === "aac" && a.sample_rate === "48000", "audio codec"], [d >= 24 && d <= 45, `length ${d}`], [head, "faststart"], [k === "clean" ? I > -40 && I < -20 : I > -15.5 && I < -12.5, `loudness ${I}`], [TP <= -0.9, `peak ${TP}`]].filter(([ok]) => !ok).map(([, w]) => w);
  bad += why.length ? 1 : 0; console.log(`${r.n} ${k.padEnd(6)} ${d.toFixed(1)}s ${I} LUFS ${TP} dBTP ${(fs.statSync(f).size / 1e6).toFixed(1)} MB ${why.length ? "✗ " + why.join(", ") : "ok"}`);
  if (k === "voiced") await run("ffmpeg", ["-v", "error", "-y", "-i", f, "-vf", `drawbox=0:0:1080:220:red@0.22:fill,drawbox=0:1540:1080:380:red@0.22:fill,drawbox=930:960:150:580:orange@0.25:fill,fps=12/${d},scale=360:-1,tile=4x3:padding=8`, "-frames:v", "1", path.join(QA, `qa-${r.n}-${r.slug}.png`)]);
}
const q = [...jobs]; await Promise.all([0, 1, 2].map(async () => { for (let j; (j = q.shift()); ) await check(j); }));
console.log(bad ? `${bad} videos need work` : `all ${jobs.length} videos pass`); process.exit(bad ? 1 : 0);
