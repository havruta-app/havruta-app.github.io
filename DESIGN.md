# Havruta Next-Gen Spatial Academic OS

The visual language of Havruta. This file wins over any older design note in the repo.

**Who it is for:** Israeli students (Technion, Tel Aviv, Hebrew University, Ben-Gurion, Haifa) who live in Apple, Linear, Raycast, Spotify and Notion, and who are tired of 2009 university portals. The product is a modern instrument. Nothing here refers to books, parchment, scripture, notebooks or newspapers, and there is **no serif type anywhere**.

## Two moods, one system

| | Front door (`src/landing/`) | Workspace (everything behind the lock) |
|---|---|---|
| Feeling | A spaceship just landed | A cockpit: instant, quiet, precise |
| Motion | One landing sequence, slow aurora, border beam, 3D stage | State changes only, 120–250 ms. The only thing that keeps moving is the "now" beam |
| Loaded | Its own lazy chunk (JS and CSS). Signed-in students never download it | First load, inside the budget |

## Type
- **Headlines:** Rubik 600–800, letter-spacing `-0.025em` (`-0.035em` from 40px up), line height 1.05–1.2.
- **Body and controls:** IBM Plex Sans Hebrew 400/500/600. Rubik also carries every `font-bold`.
- **Numbers:** `tabular-nums` on the whole page, so clocks, grades, credits and countdowns never jiggle.
- Fonts are self-hosted (`display: swap`), not loaded from Google: Havruta works offline and tells no third party who visits.

## Dark: Cosmic Midnight Glass
- Canvas `#060B18` → `#0A1224` with a fixed aurora wash: sapphire `#14274E`, indigo `#312E81` at low opacity, a breath of warm gold. Never `#000`, never `#111827`.
- Surface `rgba(15,24,46,.72)`, 1px edge `rgba(255,255,255,.08)`, inner top light `inset 0 1px 0 rgba(255,255,255,.09)`. Cards let the aurora through; `backdrop-filter: blur(12px)` is only on things that float over content (top bar, sidebar, phone bar, dialogs), because a page of blurred cards is slow on phones.
- Main action: Solar Gold `#F5B82E`, hover `#FBC94A`, ink `#07101F`, soft warm glow on hover.

## Light: Luminous Daylight Studio
- Canvas `#F3F6FC` with a cream-to-sky wash at the top. Surface `#FFFFFF`, edge `rgba(15,23,42,.06)`, shadow `0 1px 2px rgba(15,23,42,.04), 0 10px 28px -8px rgba(15,35,80,.08)`.
- Ink `#0A162E`, metadata `#56657F`. Main action: Midnight Navy `#0F2142` with a gold detail.

## The spectrum
`#A78BFA → #38BDF8 → #FBBF24`. It is the signature, so it is rare: the headline punchline, the average ring, the bar of the current menu item, the border beam. Never a background for text, never a button.

## Course identity
Six colours, the same course always has the same one, on every screen (`src/components/ui/palette.ts`): Electric Sky `#3B82F6`, Vivid Violet `#8B5CF6`, Emerald Mint `#10B981`, Solar Amber `#F59E0B`, Coral Rose `#F43F5E`, Cyber Teal `#14B8A6`. Tinted layers in light, low-glare accents in dark. A colour the student picked wins everywhere.

## Surfaces and rhythm
- **Control heights.** A main button is 44px on a phone and 40px on a computer; a small one 36 / 32. Selects draw their own arrow, so they look the same in every browser.
- **Nothing floats over content.** Help lives at the foot of the sidebar, and in the top bar on a phone. A screen's rare actions go into one "⋯" menu.
- **Never a false all-clear.** A list that is still loading shows its skeleton; "nothing is due" appears only once the data was read.
- **Day names on a phone are single letters in Hebrew.** A cut-off ה׳ reads as ו׳.
- **CSS of one screen ships with that screen** (`briefing.css`, `course.css`, `grades.css`, `halo.css`, `palette.css`, `landing.css`).
- **One box deep.** A card holds rows separated by hairlines (`.rows`), not more boxes. A tinted region is for one thing that needs attention.
- `.card` (or `<Card>`) has the edge light: a soft sheen and a brighter border under the pointer (`src/components/spotlight.ts`). Off for touch and for reduced motion.
- Radius: controls 10px, cards 18px, pills round. Page gap 24px, inside a card 20px.
- A screen has one hero: the thing the student came for, at a clearly bigger size than the rest.

## The two study partners
A golden fox and a blue cat, one 3D picture each time (`public/assets/`, see its README.txt). They appear in two places only: the front door (`src/landing/HeroMascotStage.tsx`, floating over their own light) and as the assistant's face (`src/chat/DuoAvatar.tsx`). Never beside grades, deadlines or errors. Both have a drawn stand-in for when the picture can't load.

## One way first
Where there are several ways to do something, the best one for this device is the only main button; the rest wait folded or as quiet links. On a computer that is the extension; on a phone it is "send the link to your computer", with the demo and connecting from the phone always one tap away.

## Living data
The day track with its glowing "now" beam, the average ring that fills once, week bars, thin course meters. Data moves because it changed, not to decorate.

## Icons
Own inline SVG set, 24px grid, 1.75px stroke, duotone fill inside `<IconBadge>`. **No emoji in the interface**; groups may pick one of their own.

## Hard limits
- No animation, 3D, icon or chart libraries. CSS and a few lines of pointer code.
- First load under 480 KB raw / 155 KB gzip JS (`npm run check:bundle`).
- Logical CSS only, Hebrew and English alike, no sideways scroll at 360px, 40px touch targets, text contrast 4.5:1 or better, everything still with reduced motion.
