---
name: havruta-social-studio
description: Havruta's brand book for social content - Instagram posts, carousels, Reels and stories, LinkedIn and Facebook. Use whenever asked for a post, carousel, reel, cover, banner, caption, bio or any marketing visual for Havruta (@havrutaapp).
---

# Havruta social studio

Account: Instagram/Facebook **@havrutaapp**, site **havruta-app.github.io**. Main language Hebrew (RTL); English versions on request.

## Never
- Real data: no real names, emails, Moodle URLs, tokens, QR codes, grades or course codes of a real student. Screens come from **demo mode** only (`HavrutaDemoDB`), with made-up names and codes.
- Other brands' logos or look, university logos, or claims of being endorsed by a university.
- Promises the app doesn't keep (e.g. "works with every university") — say what's tested.

## Look
- **Background**: `linear-gradient(165deg, #11223A, #1E3C62)` with two soft glows: `radial-gradient(900px 700px at 8% 4%, rgba(246,200,76,.22), transparent 60%)` (gold, top start) and `radial-gradient(900px 900px at 100% 100%, rgba(124,196,250,.14), transparent 60%)` (sky, bottom end).
- **Headline**: white `#fff`, Rubik 900, tight line height ~1.08. **Subtitle**: `#dbe6f5`, Rubik 500.
- **Accent words** (1–3 per slide): gradient text `linear-gradient(90deg, #B79CED, #7CC4FA, #8CE0B0, #F6C84C)` (purple → sky → mint → gold).
- **CTA pill**: background `#F5C431`, text `#11223A`, Rubik 900, fully rounded, e.g. "havruta-app.github.io" or "מתחילים בחינם".
- **Header**: app icon (`public/icon-512.png`, radius ~26%) + "חברותא" in Rubik 700, at the top start (right in Hebrew).
- **Slide counter pill** on carousels: "2/6", small, top end, `rgba(255,255,255,.12)` background.
- **Device frame**: phone screenshot with radius ~44px, ring `0 0 0 8px rgba(255,255,255,.12)`, shadow `0 40px 90px rgba(0,0,0,.5)`.
- Font: Rubik variable from `node_modules/@fontsource-variable/rubik` (Hebrew + Latin files), embedded with `@font-face`.
- Reference implementation: `scripts/reels/compose.mjs` (reels) — reuse its styles, don't invent new ones.

## Sizes and safe zones
- Feed post / carousel: **1080×1350** (4:5). Keep text 60px from every edge.
- Reel / story: **1080×1920** (9:16). Keep text out of the top 220px and bottom 380px (Instagram UI), and the end-side 120px (buttons). The reel cover must work cropped to 1080×1350 (center).
- Facebook cover 1640×624 (center 1200px safe on mobile), LinkedIn banner 1584×396 (logo area bottom start).

## Screens
Shoot from the running app in demo mode with Playwright: width 390, `deviceScaleFactor: 3`, Hebrew, light theme unless the post is about dark mode. Hide the demo banner if it distracts. Crop to the part that tells the story.

## Copy
- Hebrew, casual and short, student voice; gender-neutral or plural ("אתם", "נסו"). One idea per slide, ≤ 8 words in a headline.
- Caption: hook line → 3–5 lines with one emoji each → privacy line ("בלי שרת. הכול נשאר אצלכם.") → "הקישור בביו 🔗" → 5–8 hashtags (#סטודנטים #מודל #טכניון #תלאביב #חיפה #בןגוריון #לימודים #חברותא).
- Alt text for every image: one plain sentence describing what's on it (for screen readers), Hebrew.
- Reels ≤ 30s; captions burned in; export silent by default so trending audio is added in Instagram; if voice-over is wanted, English TTS sounds better than Hebrew (owner's feedback).

## Where things go
Finished assets in `docs/instagram/<topic>/` with a `README.md` holding the captions and alt texts. Big videos stay out of git unless asked (`reels-output/` is ignored). Send finished files to the owner as they're ready.
