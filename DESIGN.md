# Havruta Next-Gen Spatial Academic OS

The visual language of Havruta. This file wins over any older design note in the repo.

**Who it is for:** Israeli students (Technion, Tel Aviv, Hebrew University, Ben-Gurion, Haifa) who live in Apple, Linear, Raycast, Spotify and Notion, and who are tired of 2009 university portals. The product is a modern instrument. Nothing here refers to books, parchment, scripture, notebooks or newspapers, and there is **no serif type anywhere**.

## Two moods, one system

| | Front door (`src/landing/`) | Workspace (everything behind the lock) |
|---|---|---|
| Feeling | A spaceship just landed, on a phone first | A cockpit: instant, quiet, precise |
| Motion | A 3D core that turns by itself and under a finger, a tilting stage, slow aurora, border beam | State changes only, 120–250 ms. The "now" beam, a running focus timer and the pair's small moods are all that keeps moving |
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

## The front door
- **The map of institutions** (`CountryMap.tsx`, `country.ts`): the country as a lit slab, drawn on a 2D canvas from `places.json` (`python tools/campus-map/country.py`). Gold pin: in our list. Blue pin: connected by its Moodle address. One finger turns it and never traps the page's scroll until it is zoomed in. No borders, no place names, no tiles from a server.
- `orbit.ts` draws the core on two canvases, one behind the pair and one in front of it: a point sphere, arcs, three gyroscope rings. Our own projection on Canvas 2D, no library. 132 points on a phone, 200 on a computer; it stops when out of sight or when the tab is hidden, and is one still drawing with reduced motion.
- **The phone is the flagship.** The core, the pair, the headline and both buttons are inside 375×812. Nothing 3D is hidden on a phone or waits for a mouse. A sideways swipe spins it; `touch-action: pan-y` leaves the page free to scroll.
- **Two drawings, not one dimmed.** Night adds light on midnight; day uses solid ink (navy, sapphire, amber) on a studio canvas.

## The spectrum
`#A78BFA → #38BDF8 → #FBBF24`. It is the signature, so it is rare: the headline punchline, the average ring, the bar of the current menu item, the border beam. Never a background for text, never a button.

## Course identity
Six colours, the same course always has the same one, on every screen (`src/components/ui/palette.ts`): Electric Sky `#3B82F6`, Vivid Violet `#8B5CF6`, Emerald Mint `#10B981`, Solar Amber `#F59E0B`, Coral Rose `#F43F5E`, Cyber Teal `#14B8A6`. Tinted layers in light, low-glare accents in dark. A colour the student picked wins everywhere.

## Surfaces and rhythm
- **Control heights.** A main button is 44px on a phone and 40px on a computer; a small one 36 / 32. Selects draw their own arrow, so they look the same in every browser.
- **The assistant** floats only on a computer (`src/chat/AskFab.tsx`). On a phone it is a small face in the top bar, so nothing covers the content. Help lives at the foot of the sidebar, and in the top bar on a phone.
- **Three kinds of action, no more:** one main button per screen (`<Button>`), quiet grey ones for the rest (`.act`, `variant="subtle"`), and icon buttons. Blue text is only a link inside a sentence. A screen's or a post's rare actions go into one "⋯" menu (`MoreMenu`).
- **A course has five tabs** (`src/components/CourseTabs.tsx`): materials, assignments, grades, study, community, and staff tools for staff. The parts of a tab sit in a quiet second row. A new part joins an existing tab; there is no sixth.
- **Staff tools have four** the same way: grading, grades, live class, manage. Grading fills the screen: the work, the panel beside it, and a foot that is always there with the grade and one main button.
- **Never a false all-clear.** A list that is still loading shows its skeleton; "nothing is due" appears only once the data was read.
- **Day names on a phone are single letters in Hebrew.** A cut-off ה׳ reads as ו׳.
- **CSS of one screen ships with that screen** (`briefing.css`, `course.css`, `grades.css`, `focus.css`, `duo.css`, `halo.css`, `palette.css`, `landing.css`).
- **One box deep.** A card holds rows separated by hairlines (`.rows`), not more boxes. A tinted region is for one thing that needs attention.
- `.card` (or `<Card>`) has the edge light: a soft sheen and a brighter border under the pointer (`src/components/spotlight.ts`). On a touch screen it lights under the finger. Off for reduced motion.
- Radius: controls 10px, cards 18px, pills round. Page gap 16px (12 on a phone), inside a card 16px (14 on a phone).
- **Dense, not crowded.** Icons 16–20px, badges 30–32px, a page title 20–24px in one band with its actions. On 1440×900 the home screen shows the day, the deadlines, the grades, the messages and the courses together (three columns); on 375×812 the greeting, the day and the first deadlines. `e2e/workspace.spec.ts` checks it.
- **Card edge:** a plain hairline and almost no shadow, in both themes. Colour and light on an edge mean "look here": the pointer's glow, the current screen, now.
- A row of choices is `.seg` with a `<Pill at={value} />` that slides to the chosen one.
- A screen has one hero: the thing the student came for, at a clearly bigger size than the rest.

## The two study partners
A golden fox and a blue cat, one 3D picture each time (`public/assets/`, see its README.txt): on the front door (`src/landing/HeroMascotStage.tsx`), and small, with a mood, inside the app (`src/components/ui/DuoMoodAvatar.tsx`; `ui/Duo.tsx` loads it lazily).

| Mood | Where |
|---|---|
| welcome | The assistant, a first empty screen, the timer before it starts |
| thinking | The assistant is writing |
| focus | The focus timer is running |
| celebrate | Everything due this week is handed in, a pack of cards is done, a break has started |
| sleepy | The greeting between 01:00 and 05:00 |
| oops | The assistant failed, a page crashed |

The words beside it say the same thing; the picture is decoration. Never next to a low grade or a late assignment. A drawn mark stands in when the picture can't load.

## One way first
Where there are several ways to do something, the best one for this device is the only main button; the rest wait folded or as quiet links. On a computer that is the extension; on a phone it is "send the link to your computer", with the demo and connecting from the phone always one tap away.

## Tabs and split view
Nothing is shown until it is needed: one tab has only two quiet buttons in the header, and the bar (36px) comes with the second tab. A course tab carries the course's dot, never a coloured background. In split view the pane in use has a thin accent on top and a bold heading; the other is not dimmed, because people read from it.

## Living data
The day track with its glowing "now" beam, the average ring that fills once, week bars, thin course meters. Data moves because it changed, not to decorate.

## Icons
Own inline SVG set, 24px grid, 1.75px stroke, duotone fill inside `<IconBadge>`. **No emoji in the interface**; groups may pick one of their own.

## Hard limits
- No animation, 3D, icon or chart libraries. CSS and a few lines of pointer code.
- First load under 480 KB raw / 155 KB gzip JS (`npm run check:bundle`).
- Logical CSS only, Hebrew and English alike, no sideways scroll at 360px, 40px touch targets, text contrast 4.5:1 or better, everything still with reduced motion.
