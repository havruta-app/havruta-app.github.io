# Social studio (not part of the app)

Brand rules: `.claude/skills/havruta-social-studio/SKILL.md`. Demo data only.

## Carousel (4:5, 1080×1350)
```bash
npx vite --port 5173 &          # only if slides use "shot" (live demo screens)
node tools/social-studio/carousel.mjs tools/social-studio/example.json
```
Output: `social-output/<name>/01.png …`, `caption.txt`, `alt.txt` (not committed).
Slide fields: `title`, `hl` (accent words), `text`, `shot: { route, scroll, height }`, `alt`, `end: true` + `cta`.

## Reels (9:16, 1080×1920)
Uses ffmpeg (installed here: `ffmpeg -version`; elsewhere `sudo apt install ffmpeg` / `brew install ffmpeg`).
The pipeline is `scripts/reels/` (`lib.mjs` records demo screens, `compose.mjs` draws captions and joins scenes).
Export silent; add trending audio inside Instagram.
