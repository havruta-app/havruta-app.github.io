#!/usr/bin/env node
// The posts of the "About us" screen (#/news), made from our own carousels and reels.
//   node scripts/news/build.mjs             everything
//   node scripts/news/build.mjs --only=05   one post and one video with this number
// Needs the outputs of scripts/carousels (screens) and scripts/reels-factory (videos), which are not in the repo.
// What belongs only to Instagram is left out: the closing slide or scene, slide numbers, "swipe", hashtags and emojis.
// A new post: add it to scripts/carousels/content.mjs or scripts/reels-factory/content.mjs, a title below, and run this.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ROOT, launch } from "../carousels/lib.mjs";
import { carousels } from "../carousels/content.mjs";
import { slideHtml } from "../carousels/slides.mjs";
import { content as reels } from "../reels-factory/content.mjs";
const run = promisify(execFile), OUT = path.join(ROOT, "public/news"), REELS = path.join(ROOT, "reels-output"), DATA = path.join(ROOT, "src/news/posts.json");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const wanted = (id) => !only || only.includes(id);

/** [date, Hebrew title, English title] */
const POSTS = {
  "01": ["2026-12-22", "מחברים את Moodle תוך דקה, גם לטלפון", "Connect Moodle in a minute, on the phone too"],
  "02": ["2026-12-22", "מילואים או מחלה? תאריך אחד מעדכן הכול", "Reserve duty or illness? One date updates everything"],
  "03": ["2026-12-22", "מחשבון ציונים שמבין אוניברסיטה ישראלית", "A grade calculator that knows Israeli universities"],
  "04": ["2026-12-22", "לוח זמנים שנבנה אחורה מהדדליין", "A schedule built backwards from the deadline"],
  "05": ["2026-12-22", "מערכת שעות בלי התנגשויות", "A timetable with no clashes"],
  "06": ["2026-12-22", "דף נוסחאות שמסדר את עצמו", "A formula sheet that arranges itself"],
  "07": ["2026-12-22", "המבחן מחר? כרטיסיות חזרה", "Exam tomorrow? Flashcards"],
  "08": ["2026-12-22", "קישור אחד, וכל הקבוצה מתרגלת", "One link, and the whole group practises"],
  "09": ["2026-12-22", "תשובה מהחומר, עם מספר עמוד", "Answers from the material, with a page number"],
  "10": ["2026-12-22", "באיזו דקה הוא הסביר את זה?", "At which minute was that explained?"],
  "11": ["2026-12-22", "פיד לקורס, שבו תשובות לא נעלמות", "A course feed where answers don't get lost"],
  "12": ["2026-12-22", "לומדים ביחד, כל אחד מהבית", "Study together, each from home"],
  "13": ["2026-12-22", "כמה שרתים יש לנו? אפס", "How many servers do we have? None"],
  "14": ["2026-12-22", "מתרגלים? יש כאן כלים גם לכם", "Teaching? There are tools for you too"],
};
const VIDEOS = {
  "01": ["2026-12-22", "חברותא בחצי דקה", "Havruta in half a minute"],
  "02": ["2026-12-22", "מה השתנה ב-Moodle", "What changed in Moodle"],
  "03": ["2026-12-22", "חזרה ממילואים", "Back from reserve duty"],
  "04": ["2026-12-22", "כמה צריך במבחן", "What you need in the exam"],
  "05": ["2026-12-22", "תכנית לשבועיים", "A two-week plan"],
  "06": ["2026-12-22", "שיתוף בוואטסאפ", "Sharing on WhatsApp"],
  "07": ["2026-12-22", "לשאול את המצגת", "Ask the slides"],
  "08": ["2026-12-22", "סילבוס חכם", "A smart syllabus"],
  "09": ["2026-12-22", "המבחן מחר", "Exam tomorrow"],
  "10": ["2026-12-22", "למצוא הכול מהר", "Find anything fast"],
  "11": ["2026-12-22", "פיד וחדר לימוד", "Feed and study room"],
  "12": ["2026-12-22", "איפה המידע שלי", "Where my data is"],
  "13": ["2026-12-22", "כלים לסגל", "Tools for staff"],
};

const plain = (s) => s.replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F]/gu, "").replace(/\s+/g, " ").trim();
const old = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA, "utf8")) : { posts: [], videos: [] };
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "news-"));
const webp = (from, to, w, q) => run("ffmpeg", ["-v", "error", "-y", "-i", from, "-frames:v", "1", "-vf", `scale=${w}:-2:flags=lanczos`, "-c:v", "libwebp", "-quality", String(q), "-compression_level", "6", to]);

const browser = await launch(), queue = carousels.filter((c) => wanted(c.id));
await Promise.all([0, 1, 2].map(async () => {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  for (let c; (c = queue.shift()); ) for (const [i, s] of c.slides.filter((x) => x.k !== "end").entries()) {
    await page.setContent(slideHtml(s, i + 1, c.slides.length));
    await page.evaluate(async () => {
      document.querySelector(".top .n")?.remove();
      for (const p of document.querySelectorAll(".pill")) if (p.textContent.includes("החליקו")) p.remove();
      await document.fonts.ready; await Promise.all([...document.images].map((x) => x.decode()));
    });
    const f = path.join(tmp, `${c.id}-${i}.png`); await page.screenshot({ path: f });
    await webp(f, path.join(OUT, `p${c.id}-${i + 1}.webp`), 1080, 78);
    if (!i) await webp(f, path.join(OUT, `p${c.id}-s.webp`), 480, 74);
  }
}));
await browser.close();
for (const id of Object.keys(VIDEOS).filter(wanted)) {
  const dir = path.join(REELS, fs.readdirSync(REELS).find((d) => d.startsWith(`${id}-`))), src = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith("-voiced.mp4")));
  const end = JSON.parse(fs.readFileSync(path.join(dir, "timeline.json"), "utf8")).visuals.at(-1).t0;
  await run("ffmpeg", ["-v", "error", "-y", "-i", src, "-t", String(end), "-vf", "scale=720:-2", "-af", `afade=t=out:st=${end - 0.25}:d=0.25`, "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "72k", "-ac", "1", "-map_metadata", "-1", "-movflags", "+faststart", path.join(OUT, `v${id}.mp4`)]);
  await webp(path.join(dir, "cover.png"), path.join(OUT, `v${id}-s.webp`), 480, 74);
}
fs.rmSync(tmp, { recursive: true });
const posts = carousels.filter((c) => POSTS[c.id]).map((c) => (!wanted(c.id) && old.posts.find((p) => p.id === c.id)) || {
  id: c.id, date: POSTS[c.id][0], he: POSTS[c.id][1], en: POSTS[c.id][2], hook: plain(c.hook), text: c.bullets.map(plain),
  slides: c.slides.filter((s) => s.k !== "end").map((s) => plain(`${s.t.replace(/\*|\n/g, " ")}. ${s.a}`)),
});
const videos = Object.entries(VIDEOS).map(([id, [date, he, en]]) => (!wanted(id) && old.videos.find((v) => v.id === id)) || { id, date, he, en, hook: plain(reels[id].hook), text: reels[id].b.map(plain) });
const newest = (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);
fs.writeFileSync(DATA, JSON.stringify({ posts: [...old.posts.filter((p) => p.fresh), ...posts.sort(newest)], videos: [...old.videos.filter((v) => v.fresh), ...videos.sort(newest)] }, null, 1) + "\n");
console.log(`${posts.length} posts, ${videos.length} videos, ${(fs.readdirSync(OUT).reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0) / 1e6).toFixed(1)} MB in public/news`);
