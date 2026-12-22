# Reels factory

Thirteen Hebrew Instagram reels (1080×1920) made from the real app in demo mode, each with a narrated and a clean version.

```bash
npx vite --port 5173                                    # needed only for --capture
node scripts/reels-factory/render.mjs --only=03         # one reel
node scripts/reels-factory/render.mjs --all             # all of them
node scripts/reels-factory/render.mjs --all --capture   # record the app screens again first
node scripts/reels-factory/render.mjs --only=03 --stills=auto   # quick frames in reels-output/_check
node scripts/reels-factory/qa.mjs                       # format, loudness, contact sheets
```

Everything lands in `reels-output/` (not committed). Open `reels-output/index.html` to preview and copy the texts. Nothing is posted.

| File | What it does |
|---|---|
| `scripts.mjs` | What is said and what is on screen, line by line |
| `content.mjs` | Captions, tags, story text, posting order |
| `clips.mjs`, `capture.mjs`, `lib.mjs` | Record the app (Playwright, demo data, mocked AI) |
| `stage.js`, `stage.css` | The video frame: screens, drawn scenes, captions |
| `timeline.mjs`, `audio.py`, `render.mjs` | Timing, sound, video |
| `voice.py`, `voice-lines.json` | Narration. The lines carry vowel points, so words are read correctly |
| `kit.mjs`, `qa.mjs` | Upload texts, dashboard, checks |

`render.mjs` needs ffmpeg and a Python with numpy, scipy and soundfile (`REELS_PYTHON=/path/to/python`).

## Narration

Voice: [Chatterbox Multilingual](https://github.com/resemble-ai/chatterbox) (MIT) with its published Hebrew sample voice. It adds an inaudible "made by AI" watermark, which we keep. Every line is transcribed again with [ivrit.ai's Whisper](https://huggingface.co/ivrit-ai/whisper-large-v3-turbo-ct2) (Apache-2.0) and recorded again until the words match.

```bash
HAVRUTA_TTS=/path/to/models THREADS=4 python scripts/reels-factory/voice.py reels-output/_voice 0/1
```

Finished lines are skipped. `--redo=03-2,07-1` records those lines again. After changing a `say` in `scripts.mjs`, change the same line in `voice-lines.json`. It runs on a CPU, about a minute a line, and needs 8 GB of memory.
