---
name: havruta-frontend-qa
description: Visual and mobile/RTL QA for Havruta. Use when checking or polishing how screens look, after UI changes, or when asked to check the phone version, dark mode, Hebrew/English layout, overflow, clipped menus or overlapping text.
---

# Havruta frontend QA

## The standard ("calm craftsmanship")
- Calm palette in light and dark: soft tints, no harsh saturated reds/blues/yellows, no pure black or pure white surfaces. Use the theme tokens already in `src/index.css`, not new hex colors.
- Radius: controls 8px (`rounded-lg`), cards and dialogs 12–16px (`rounded-xl`/`rounded-2xl`). Hairline borders. Generous padding; one primary action per card.
- Type: clear hierarchy, Rubik; numbers `tabular-nums`. No truncated labels that hide meaning; wrap instead.
- Empty states: icon + one helpful sentence + one action.
- Motion: 150–200ms on hover/open/collapse; respect `prefers-reduced-motion`.
- Desktop: vertical sidebar on the start edge. Phone: bottom nav, nothing wider than the screen at 360–430px, tap targets ≥ 40px.
- Paired dropdowns: two selects on one row get `grid grid-cols-2 gap-2` (or `flex-1 min-w-0` each) and `w-full min-w-0`; a search box takes its own full row above them. Popovers clamp to `max-w-[calc(100vw-2rem)]`.
- Inputs on phones are 16px (`text-base sm:text-sm`) so iOS doesn't zoom.

## RTL / LTR rules
- Logical classes only: `ms- me- ps- pe- start- end- text-start text-end border-s border-e rounded-s rounded-e`. Never `ml- mr- pl- pr- left- right- text-left text-right`. `npm run check:rtl` enforces it.
- Icons that point a direction (arrows, chevrons) flip with `rtl:rotate-180` or a logical variant.
- Mixed text (course codes, emails, numbers inside Hebrew): wrap in `<bdi>` or `dir="ltr"` / `dir="auto"`.
- Every label in `src/i18n/he.json` and `en.json`; check English isn't much longer and breaking the layout.

## How to check
1. Start the app: `npx vite --port 5173` (background). For long-text stress open `/?demo=stress` (or `?demo=staff`, `?demo=empty`).
2. Run the shooter: `node .claude/skills/havruta-frontend-qa/shoot.mjs /tmp/qa` (all screens × 375/1440 × he/en × light/dark), or `--quick`, or `--routes=grades,schedule`.
   It enters demo mode, saves a screenshot per screen and writes `report.txt` with sideways scrolling, off-screen elements and small tap targets.
3. Look at the screenshots yourself (Read the PNGs) for what a script can't see: overlapping text, clipped dropdowns/dialogs, poor contrast in dark mode, misaligned rows, mirrored icons, English overflow.
4. Open menus/dialogs that matter (course menu, add dialogs, command palette `Ctrl+K`) and shoot them too; dialogs must fit at 375px and scroll inside, not the page.
5. Fix, then run `npm run verify`. Mention anything not checked (real Moodle data, real phone, iOS Safari).

Playwright MCP (in `.mcp.json`) can do the same interactively: `browser_resize` to 375×812, navigate, `browser_take_screenshot`.
Demo data only, never real accounts.
