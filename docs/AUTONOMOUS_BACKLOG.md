# Autonomous backlog: v2.x → v3.0

<!-- RESUME_HERE -->
**RESUME_HERE**
- Phase: 6 (polish)
- Phase 6 done for this run. Next session: the live checks under "Needs a person", then whatever they turn up
- Tests: 284 passed
- Initial bundle: JS 465.6 KB raw / 146.9 KB gzip · CSS 81.0 KB raw / 15.0 KB gzip (`npm run check:bundle`) (`npm run check:bundle`)
- Last commit: see git log
- Push policy for this run: commit only, no push (the run's instructions say not to push unless asked)
<!-- /RESUME_HERE -->

Status: `[ ]` todo · `[~]` in progress · `[x]` done · `[BLOCKED]` with reason.

## Baseline (measured 2026-12-17, before this run)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | 0 errors |
| `npm test` | 21 files, 163 tests passed |
| `npm run build` | OK |
| Initial JS | 458,239 B raw / 144,810 B gzip (`index-*.js`) |
| Initial CSS | 70,070 B raw / 12,870 B gzip |
| Largest lazy chunks | AI SDK 449 KB, pdf.js 444 KB, KaTeX 259 KB, MSAL 252 KB |

## Phase 0: audit of earlier specs

Already in the repo and tested (no action): diagnostics wizard and anonymous log, roles and institutions,
QR pairing (6-digit code, anti-replay, fragment removal), cloud hardening (tombstones, SHA-256, re-permission,
Dropbox scope recovery), key-bound staff badge, course id across semesters (v1 hashes kept), signed owner
moderation (seq anti-rollback, app_lock keeps export), encrypted reports, analytics guard, E2EE group files,
Israeli grades (moed A/B/C, pass/exempt, reserve-duty overrides, protective exam, minimum exam mark),
Markdown + KaTeX + code with BiDi isolation, RFC 5545 `.ics` (CRLF, 75-octet folding, stable UID, VALARM),
past exams, local RAG with page citations, SM-2 flashcards, practice quiz, rooms (TURN test, screen share,
whiteboard, one presenter).

Gaps found:
- [x] P0.1 No `validate:ads`, `check:i18n`, `check:bundle` scripts in `package.json`.
- [x] P0.2 Firefox package of the extension (only the Chromium zip is built).
- [x] P0.3 Room shared notes were last-whole-document-wins: fixed in 3.1.
- Ads manifest stays v1 house tips: affiliate campaigns are a content decision for the owner; the validator already rejects non-https links and HTML.

## Phase 1: UX, cold start, free extension distribution
- [x] 1.4 Light / dark / system theme (no flash), density, reduced motion
- [x] 1.1 Command palette (Ctrl/Cmd+K), bilingual fuzzy search, quick actions
- [x] 1.2 Demo mode in a separate database
- [x] 1.3 WhatsApp share (course + group with warning), Open Graph tags, better empty states
- [x] 1.4b Mobile bottom navigation counters (safe area already in place)
- [x] 1.5 Load-unpacked guide with live detection; Firefox zip; `docs/free-extension-stores.md`

## Phase 2: student power features
- [x] 2.1 Planner: external assignments, agenda/week/month, workload heatmap, backward scheduler
- [x] 2.5b Focus timer + study sessions log + weekly summary + 90-day heatmap
- [x] 2.2 Exam sensitivity matrix, GPA what-if, CSV (UTF-8 BOM, formula-injection safe), print, SVG charts, degree plan
- [x] 2.3 Notebook per course: Markdown/KaTeX, versions (20), `[[wiki]]` links + backlinks, cheat-sheet builder (print)
- [x] 2.4 Syllabus mastery tracker
- [x] 2.5 Anki import, cloze, cram mode
- [x] 2.6 Citation side panel with highlighted chunk (checked through the source list; numbered [n] links in a streamed AI answer need a real API key to see live)

## Phase 3: collaboration and staff tools
- [x] 3.1 Room notes: line-level Lamport merge (unit test with 3 peers in 4 merge orders; also run live with 3 browsers over a local relay)
- [x] 3.2 Group exam kanban: `src/social/kanban.ts` (per-field LWW, delete as a timestamped field, card sanitizing), `GroupBoard.tsx` tab in each group, cards sent encrypted with the group key as Nostr events through the outbox. Two browsers through a local relay: card arrives, concurrent "take it" + move both kept, delete reaches the other side. Changes travel over Nostr only, not over the room DataChannel (relay round trip is about a second).
- [x] 3.3 Polls: `src/social/polls.ts` (2–6 options, single/multi, closing time, latest vote per pubkey wins, late votes ignored, withdraw), `Poll.tsx` in the composer and posts. Votes are signed Nostr events tagged to the poll; in groups they are encrypted with the group key. Votes that arrive before the poll are parked. Two browsers in a group: poll arrives, both votes counted, a changed vote reaches the other side.
- [x] 3.4 Outbox inspector: `src/sync/backoff.ts` (doubling wait 5 s → 30 min with jitter, states, item names), outbox keeps items that failed 10 times as "failed" instead of deleting them, retry now, delete (an unsent post is removed with it), copy (the readable post text when it is on the device). Card in Settings and a 📤 count in the header. Browser check with the relay blocked: count shows, retry waits longer, delete clears it.
- [x] 3.5 Staff tools tab (staff courses only, lazy): course snapshot from `gradereport_user_get_grade_items` for the whole class (memory only, never saved) or a pasted column; mean, median, sample std, quartiles, IQR, missing, histogram (`src/staff/stats.ts`). FAQ: local PII scrub (`src/staff/pii.ts`: emails, phones, ID numbers, long numbers, URLs with query strings, participant names with Hebrew prefixes), preview of exactly what is sent, cost estimate first, streamed bilingual FAQ, copy as Markdown/HTML. Office hours: slots, `.ics`, bilingual announcement (`src/staff/officeHours.ts`). Demo browser check passed. Not tested live: the whole-class grade report on a real Moodle (needs a staff account).

## Phase 4: hardening
- [x] 4.1 Multi-tab (`src/sync/tabs.ts`): BroadcastChannel (storage-event fallback) locks every tab when one locks and passes language changes on (theme and density already followed through localStorage); cloud sync and outbox sending run under Web Locks (localStorage lease fallback, in-page queue when there is no storage), auto-sync skips when another tab is syncing. Two real tabs: language and lock follow.
- [x] 4.2 `ErrorBoundary` around every page (resets on navigation): reload, encrypted emergency backup, anonymous details (scrubbed), clear cache only. Storage card in Settings (`navigator.storage.estimate()` + per-part sizes; clear cache; delete file text with a typed confirmation; never grades, notes or the vault). PWA switched to `registerType: "prompt"`: a banner offers the new version instead of reloading mid-work; checks for updates hourly. Browser check: a corrupted note shows the recovery screen inside the app frame and navigation recovers.
- [x] 4.3 Logical CSS: a sweep found no left/right-only classes left in components (the only physical `left` is a centered toast). Added `npm run check:rtl` (`tools/check-rtl.mjs`) so new ones fail the check.
- [x] 4.4 Security sweep: `src/lib/safe.ts` (`safeHref`: https / mailto / in-app routes only; `parseJson`), applied to Moodle module links, planner and board links, stored ad cache, Dropbox headers, folder backups, sealed-file metadata, AI stream lines (a bad line is skipped instead of ending the answer), tab leases. postMessage handlers already check source/origin and request ids; the only innerHTML is KaTeX output (`trust: false`). CSP `<meta>` added to the built site only (`vite.config.ts`): scripts from self + hashed theme snippet + Google sign-in + Cloudflare beacon; network https/wss anywhere (each school's Moodle, own relays and AI), plain http only to localhost. Browser checks with the CSP: dark theme, local Moodle, PDF import, notes, rooms, feed: no violations; http to another host is blocked as intended. Not tested live under the CSP: Google/Microsoft/Dropbox sign-in popups. `npm audit --omit=dev`: KaTeX 0.16 low advisory → upgraded to 0.19.1 (math still renders), now 0 vulnerabilities. Also fixed: a poll vote changed within the same second could lose to the earlier one.
- [x] 4.5 Accessibility: skip link to `<main id="main">`, `useFocusTrap` (Tab wraps, Esc closes, focus returns) on the command palette, citation panel, class dialog and connect progress; header/footer/nav/main landmarks already present; live regions on outbox, polls, staff FAQ, crash notes. Tap targets: logo and Settings jump chips raised to 44/36 px. Keyboard browser check passed; no horizontal overflow at 360 px on dashboard, calendar, grades, groups, settings.
- [x] 4.6 Paging (`ShowMore.tsx`, `usePaged`): feed and past exams 20 at a time (resets on filter/sort/course), card list 50, admin "observed users" 50; the audit log already scrolls in its own box. Browser check with 45 extra posts: 20 shown, 20 more on click.

## Phase 5: public pages and docs
- [x] Public pages: `public/terms.html` (terms, academic disclaimer, content removal, contact and partnerships; HE/EN, linked in the footer and from privacy), privacy page fixed (analytics and affiliate wording). README HE/EN, `docs/architecture.md` (8 Mermaid diagrams), security model §12 CSP and §13 v3 additions, launch checklist §6–7.

## Log

## Needs a person (live checks, cannot be done from this sandbox)

- [ ] A study room between two real devices on university Wi-Fi; set a TURN server if they cannot connect.
- [ ] The live calendar subscription on a real phone calendar (Google / Apple).
- [ ] Publishing a moderation list and a report through real public relays.
- [ ] Google Drive and Dropbox file attachments at havruta-app.github.io.
- [ ] Installing to the Home Screen on an iPhone and getting a notification.
- [ ] Staff key in a real Technion Moodle profile (badge shows 🎓 ✓).

## Phase 6: polish
- [x] Plural of "tries" in cram mode (Hebrew one/two/many).
- [x] Clock-change bug (Israel daylight saving): study windows and weekly classes were "midnight + minutes", so on the change day an 18:00 window came out at 19:00; the 14-day view stepped by 24 hours, so after the autumn change its days shifted. Now `atLocal` sets the clock time on the date and `shiftDays` moves by calendar days (`src/planner/plan.ts`). `tests/plannerDst.test.ts` runs in Asia/Jerusalem around 26 March and 31 October 2027 (failed before the fix). Calendar exports were already in UTC and are unaffected.
- [x] `docs/technion-playbook.md`: a one-class pilot plan (message to the class, what testers try, collecting anonymous reports, what to watch, Technion specifics).
- [x] Tel Aviv feedback: (1) a pasted link failed when "Copy link address" wasn't offered: `extractAppLink` now finds the link anywhere in the text, including inside Chrome's "Copy link to highlight" address (URL-encoded) and in copied text; test with a path site (`moodle.tau.ac.il/2026`). (2) The extension download was hidden at the bottom under "paste token" for SSO institutions: now a "Want one click?" panel with the download sits in the main connect section.
- [x] Update bug found by the owner: v3 switched the service worker to "ask before updating", but pages from before v3 can't show the banner, so the new version waited forever and refreshing didn't help. Now a new version pings open pages on install; if none answers (old pages only), it takes over at once as before. Tested in a browser with real builds: old → new moves by itself; old → the build without the fix stays stuck (reproduces the report); new → newer shows the banner and updates on "Refresh".
- [x] Year in account names (owner report from Tel Aviv): names were built from the first part of the host, so path-based sites (`moodle.tau.ac.il/2026`) showed no year. `accountLabel` / `siteYear` in `src/moodle/institutions.ts` read the year by each institution's pattern, used on the dashboard, deadline filter, expired banner, disconnect prompt, live calendar, phone pairing and Moodle check. Also: two yearly sites with the same user number no longer share one account id (`accountIdFor` in `src/moodle/sync.ts`; existing ids unchanged). Tests in `tests/accountYear.test.ts`.
- [x] Recordings (Panopto), owner request: a "Recordings" card at the top of course materials. Finds Panopto activities and links in sections (LTI, URL resources, Panopto plugins, items named "recordings"), and the Panopto block via `core_block_get_course_blocks` (direct folder links when its content has them). LTI links open through Moodle in the browser: Moodle allows automatic login only for its own app (`tool_mobile_get_autologin_key` → `apprequired`), so the browser's Moodle session is used. When nothing is found: links to the course page and the course's external tools page. `src/moodle/recordings.ts`, tests in `tests/recordings.test.ts`, a sample item in demo mode. Needs a live check on a real course with Panopto in the top menu.
- [x] Keyboard shortcuts: `g` + d/c/g/r/f/s and `?` for a help window (focus trap, Esc). Uses the physical key, so it works on a Hebrew layout; off while typing in a field. Tests in `tests/keys.test.ts`; checked in a browser.

## Ideas for later (from the owner, December 2026)

- **Walking directions to the classroom** in "My campus": the next class is known, the campus map is known; missing are entrances and floors, and a way to know where the student stands. Using the phone's location needs the owner's decision first: until now Havruta never asks for it. A version without location: choose "I am at building X" and get the way on the map.
