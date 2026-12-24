---
name: havruta-experiential-design
description: How Havruta should look and feel beyond "Tailwind boxes": motion, depth, celebration and empty states, within the bundle budget and with calm colors. Use before restyling a screen, adding animation or visual polish, or when the owner says it looks generic.
---

# Havruta experiential design

**The visual language (type, colors, surfaces, landing) is in `DESIGN.md` at the repo root, and it wins over this file.** This skill lists the motion primitives and the working rules.

Goal: calm and friendly, with small moments of delight. Never loud, never slow. Linear / Things 3 / Notion Calendar, not a game.

## Budget first
- CSS initial budget is tight (≈19 KB gzip). Prefer **inline SVG and inline `style`** for one-off visuals; add global CSS only for reusable primitives (a few lines each).
- No animation or 3D libraries (framer-motion, gsap, three, lottie, spline). Native CSS, SVG, Web Animations, View Transitions.
- Heavy visuals live in lazy chunks (`React.lazy`, dynamic `import()`).
- Run `npm run check:bundle` after any visual change.

## Look: tokens, colors, icons
- **Light**: cool mist canvas, white cards, navy (`--color-navy`) for the main action and the current menu item, pastel course colors. **Dark**: midnight navy canvas, slate cards with a thin light top edge, gold for the main action. Both come from the variables in `src/index.css`; Tailwind's slate/brand/amber/… scales flip by themselves, so **never write `dark:` classes** (they cost CSS and usually break the flip).
- A one-off color that differs between the themes: `ld(light, dark)` from `src/components/ui/palette.ts` in an inline style. Not `light-dark()` (older Safari).
- **Course colors**: `toneOf(courseHash | name | code)` → one of six tones; put `toneVars(tone)` on the element and use `var(--course-bg / -border / -accent / -text)`. `courseBlock(tone)` for calendar/timetable blocks. Never a color from an ad-hoc hash.
- **Icons**: `<AppIcon n="calendar" />` in text, `<IconBadge n="calendar" tone="sky" size={36} />` in a tinted square, `<PageTitle n tone>` for page headings (`src/components/ui.tsx`). **No emoji in the UI** (only inside text people send or write). A new icon: one 24px path, 1.75 stroke; first-screen icons in `AppIcons.tsx` (under 4 KB of paths), everything else in `moreIcons.ts`.
- Status: `.pill-ok / -info / -warn / -urgent / -quiet`. Never dim text with `opacity`: use a lighter slate, so contrast stays above 4.5:1.
- Phone grids: always give the base case, `grid grid-cols-1 sm:grid-cols-2`, or long text pushes the card open.

## Primitives that already exist (reuse them)
| Need | Use |
|---|---|
| Screen change | View Transitions in `useRoute(true)` (`src/components/hooks.ts`) + `::view-transition-*` in `src/index.css` |
| Card entering | `animate-fade-up`, `animate-pop` (`src/index.css` theme) |
| Floating hero icons | `animate-float`, `HeroBackdrop`, `AnimatedLogo` (`src/components/fx.tsx`) |
| Celebration | `confetti()` / `celebrateAt(el)` (`fx.tsx`): task done, focus session done, connected, unlocked |
| Turning card | `.flip` / `.flip-in` (both faces in one grid cell) — `FlipCard` in `src/components/Study.tsx` |
| Gauge / ring | inline SVG with `stroke-dasharray` + CSS transition (`AvgGauge` in `GradesPage.tsx`, focus ring in `FocusPage.tsx`) |
| Empty state | `EmptyState` in `CoursePage.tsx` (halo + orbiting dots around an `IconBadge`) |
| Heatmap | `heatmap()` on `FocusPage.tsx` |
| Overlay dialogs | render with `createPortal(…, document.body)`; the page wrapper animates and would trap `fixed` under the bottom nav |

## Rules
- Every motion respects `prefers-reduced-motion` (`reducedMotion()` in fx, or `motion-safe:` / a CSS media block).
- Durations: 120–250 ms for UI, up to ~1 s only for a one-time reveal (a gauge filling). Ease-out curves (`cubic-bezier(0.2, 0.7, 0.2, 1)`).
- Celebrate **real achievements only** (done, finished, connected), small and from where the user acted. Never on page load.
- Colors: soft brand tints (`brand-50…700`), amber for attention, emerald for success, rose for danger. No pure black/white, no neon.
- Depth: one soft shadow level for cards, a stronger one for overlays. Radius: controls 8px, cards 12–16px, hero 24px.
- RTL: logical properties only (`ms-/me-/start-/end-`). SVG charts may keep `direction="ltr"`.
- Text never overlaps a visual on phones: hide decorative visuals below `sm:` if space is short.

## Check before commit
1. `node .claude/skills/havruta-frontend-qa/shoot.mjs <dir> --routes=<changed>` (375 and 1440, he light/dark, en).
2. Look at the shots: overlap, clipping, contrast in dark mode, nothing moving forever in the corner of the eye.
3. `npm run verify`.
