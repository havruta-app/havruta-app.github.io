// Turns a script and its recorded lines into one timeline: when every line, picture, caption and sound happens.
import fs from "node:fs";
import path from "node:path";
import { CLIPS, OUT } from "./lib.mjs";
import { SHOTS } from "../carousels/lib.mjs";
import { caption, spoken } from "./scripts.mjs";
export const VOICE = path.join(OUT, "_voice");
const GAP = 0.2, LEAD = 0.12, TAIL = 1.7, MIN = 25.2;
const round = (x) => Math.round(x * 1000) / 1000;

export function timeline(reel, { url = (f) => `file://${f}`, draft = false, min = MIN } = {}) {
  const lines = reel.lines.map((l, i) => { const f = path.join(VOICE, `${reel.n}-${l.at ?? i}`); return { ...l, i, wav: `${f}.wav`, voice: draft && !fs.existsSync(`${f}.json`) ? { dur: spoken(l).split(/\s+/).length / 2.3, words: [] } : JSON.parse(fs.readFileSync(`${f}.json`, "utf8")) }; });
  const raw = LEAD + TAIL + lines.reduce((s, l) => s + l.voice.dur, 0) + GAP * (lines.length - 1);
  // A short reel gets a little more air between the lines, never slower speech.
  const gap = GAP + Math.max(0, (min - raw) / (lines.length - 1));
  let t = LEAD; const visuals = [], captions = [], sfx = [], said = [];
  lines.forEach((l, i) => {
    const t0 = t, t1 = t + l.voice.dur, last = i === lines.length - 1; t = t1 + gap;
    const from = i ? t0 - gap * 0.6 : 0, to = last ? t1 + TAIL : t1 + gap * 0.4, n = l.v.length;
    l.v.forEach((v, k) => {
      const a = round(from + ((to - from) * k) / n), b = round(from + ((to - from) * (k + 1)) / n), o = { ...v, t0: a, t1: b };
      if (v.clip) { const dir = path.join(CLIPS, v.clip), meta = JSON.parse(fs.readFileSync(path.join(dir, "clip.json"), "utf8")); let at = v.from ?? 0, speed = v.speed ?? 1; if (v.to) meta.dur = Math.min(meta.dur, v.to);
        // The recording should end with the line: start earlier or play a little faster rather than freeze.
        const need = b - a + 0.2; if (!v.speed && meta.dur - at > need * 1.02) speed = Math.min(1.35, (meta.dur - at) / need); if (meta.dur - at < need * speed) at = Math.max(0, meta.dur - need * speed);
        if (meta.dur < need * speed) speed = Math.max(0.8, meta.dur / need);
        Object.assign(o, { meta: { w: meta.w, h: meta.h, dur: meta.dur, t: meta.t }, base: url(dir), from: at, speed });
        for (const c of meta.clicks) { const x = a + (c - at) / speed; if (x > a + 0.05 && x < b && c <= meta.dur) sfx.push([round(x), "click"]); } }
      if (v.still) o.src = url(path.join(SHOTS, `${v.still}.png`));
      if (a > 0) sfx.push([Math.max(0, round(a - 0.05)), "whoosh"]); if (v.pill) sfx.push([round(a + 0.5), "pop"]); if (v.svg === "outro") sfx.push([round(a + 0.45), "chime"]);
      visuals.push(o);
    });
    said.push({ wav: l.wav, t: round(t0), t1: round(t1), text: spoken(l) });
    // Words with the time each one is said. The recognizer's word times are used when it heard the same number of words.
    let hi = false; const words = caption(l).split(/\s+/).map((w) => { const on = hi || w.startsWith("*"); hi = (w.match(/\*/g)?.length ?? 0) % 2 ? !hi : hi; return { w: w.replace(/\*/g, ""), hi: on }; });
    const heard = l.voice.words, S = heard[0]?.[1] ?? 0, E = Math.min(l.voice.dur, heard.at(-1)?.[2] ?? l.voice.dur), len = words.map((w) => w.w.length + 1.5), sum = len.reduce((a, b) => a + b, 0); let acc = 0;
    words.forEach((w, k) => { w.t = round(t0 + (heard.length === words.length ? Math.max(0, heard[k][1]) : S + ((E - S) * acc) / sum)); acc += len[k]; });
    // Phrases of 3–6 words, broken at punctuation when possible.
    const parts = []; let cur = []; words.forEach((w, k) => { cur.push(w); const left = words.length - k - 1; if (left && ((/[.,:?!]$/.test(w.w) && cur.length >= 2 && left >= 2) || (cur.length >= 5 && left >= 3) || cur.length === 6)) { parts.push(cur); cur = []; } }); if (cur.length) parts.push(cur);
    parts.forEach((p, k) => captions.push({ t0: k ? p[0].t - 0.06 : t0 - 0.05, t1: parts[k + 1] ? parts[k + 1][0].t - 0.06 : last ? t1 + TAIL * 0.45 : t1 + gap * 0.75, words: p }));
  });
  return { n: reel.n, slug: reel.slug, dur: round(said.at(-1).t1 + TAIL), visuals, captions, sfx: sfx.sort((a, b) => a[0] - b[0]), said };
}
export const stamp = (t, srt) => { const m = Math.floor(t / 60), s = t - m * 60; return srt ? `00:${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0").replace(".", ",")}` : `${m}:${String(Math.floor(s)).padStart(2, "0")}`; };
