# Havruta · חברותא

A study app for university students on Moodle: courses, materials, assignments, grades, calendar and timetable, study groups and live rooms, flashcards, notes, mail. Live at https://havruta-app.github.io (repo `havruta-app/havruta-app.github.io`, GitHub Pages, deploy on every push to `main`). License AGPL-3.0; the name and logo are not covered.

The owner writes in Hebrew, sometimes English. Answer in Hebrew unless they write in English. Keep updates short.
When the owner hands over a spec to run autonomously, don't stop for small questions: decide sensibly, commit per milestone after all 5 checks pass, and report what wasn't tested for real.

## How to work (every session)
- **Work quietly**: no notes between steps and no account of what you are doing. Print only a short summary in Hebrew of the result, at the end.
- **Screenshots and visual checks**: only when a design change really has to be seen, and always inside a separate sub-agent (Agent tool) that returns only a short text report. Never open pictures in the main conversation. This is the owner's standing request to use a sub-agent for it.
- **Inspect first, push back honestly**: read the code that is there before adding, so nothing is built twice or broken. If a request would cause a regression, break older versions or open a security hole, say so instead of coding around it.
- **Tests**: only the related ones while working. At the end, once: `npm run verify`, and `npm run e2e:full` too when screens or flows changed. Layout is checked in the DOM (`scrollWidth <= innerWidth`), not by eye.
- **Frozen unless the owner asks**: `extension/` (the stores review exact builds), and `version` with `src/version/` (only when preparing a release).

## Safety rails
- **Nothing overwritten silently**: before writing to a file in a linked folder, look at it again (`lastModified`); both sides changed means the student chooses, and texts are never mixed. Staff and rules from a syllabus are merged into what is there, not added twice. The calendar changes from a mail or announcement only on the student's click.
- **Everything from outside is sanitized** (Markdown, KaTeX, pasted pages, Nostr, forum, `#/s/...`), with no errors in the browser console. CSV cells go through `src/lib/csv.ts`, which stops formula injection.
- **Screens**: no emojis of the operating system, only `<AppIcon />` or inline SVG. `tabular-nums` for grades, dates and timers. Inputs are 16px on phones (`src/index.css` does it for all of them; don't override it), or iOS zooms in. `dir="auto"` and `unicode-bidi: isolate` where Hebrew meets English, code or math. The landing's main visuals are never hidden on phones (`hidden lg:block`).
- **Repo**: never commit `stats.html`, temporary screenshots or `*-output/` folders. Automatic commits on the `data` branch start with `[skip ci]`.
- **Search, syllabus reading and calendar matching**: every change comes with regression tests and must not add false positives.

## Architecture (do not break)
- 100% in the browser. No server, no database of ours, no secrets in the bundle. Anything "server-side" is either the user's own cloud, a public Nostr relay, or a static file on the `data` branch.
- Local-first: Dexie / IndexedDB (`src/db/db.ts`, versioned schema; add a new `version(n)`, never edit an old one). Moodle tokens, AI keys and the admin key live in the encrypted vault (`src/crypto/`, PBKDF2 → AES-GCM-256, PIN never stored). "Remember me on this device" is a choice, off by default (`vault.remember`/`resume`); logging out clears it.
- Moodle: multi-institution (`src/moodle/institutions.ts`), Moodle Mobile web service token, via a link, the browser extension (`extension/`) or phone pairing (QR).
- AI is BYOK only (Claude / OpenAI / Gemini, `src/llm/`), quiet and contextual, never pushy.
- Cloud backup is the user's choice: Google Drive, Dropbox, OneDrive, local folder (`src/cloud/`). Grades are sealed in backups. With a cloud and a code, devices sync shard by shard, all of it sealed (`src/sync/`, `docs/architecture.md` §5). A new synced table or setting is added in `src/sync/tables.ts`.
- Works without Moodle too (personal courses, demo mode).
- Social: course feed and open groups on Nostr (public), study groups end-to-end encrypted, rooms over WebRTC with Nostr signalling.
- Course feed posts are sealed with a key from the institution and the course code (`src/social/courseSeal.ts`); never describe it as secret. Older posts are plain and must stay readable.
- Who is in a room (`src/social/presence.ts`): one entry per device, a person with a phone and a computer counts once; only a "hello" brings someone back after a goodbye.
- Staff data that should survive moving between tools lives in `useRam` (`src/staff/ram.ts`): memory only, gone on refresh and on lock. Live queue and pulse sessions run outside their screen (`src/staff/liveSessions.ts`).
- Linked summaries folders (`src/notes/folderLink.ts`, kv `cloud.notesfolder.links`): several, each for one course or for all. Handles never leave the computer; a folder marked "also on the phone" sends its files one way through the student's own cloud (`src/cloud/files.ts`).
- **Notebooks** (`#/notebooks`, `#/notebooks/<notebook>/<item>`; `src/pages/NotebooksPage.tsx`, `src/components/notes/`; all lazy): the shelf and one notebook's workspace. The address says what is open; build it only with `bookHref`/`noteHref` (`src/notes/tree.ts`). Older addresses (`#/notes?note=`, `#/course/x?tab=notes&note=`) lead there. The course's own tab (`NotesTab.tsx`) is only a way in, plus map, files and syllabus.
  - Notes (`notes`) and files (`myFiles`) hold the contents, each with a folder path (`folder`, `dir`) and maybe a `notebookId`. Every course, and `GENERAL`, is a notebook with no row; the `notebooks` table holds extra ones (`nb-…`) and changes of name, color, cover and pin. `placeIn(book)` says what to write on a new item, `bookOf(x)` where it is. Everything that moves or renames goes through `src/notes/books.ts` (`moveThing`, `renameFolder`…), also from dragging (`dnd.ts`).
  - With nothing open, a notebook is a table of covers and sheets (`BookGrid.tsx`; the folder is in the address, `?in=`), or a list (`BookTree.tsx`); both use `useActs`. An open item takes the whole width, the list beside it only when asked for. Sheets show the page a PDF was left on (`pdf-studio/lastPage.ts`); the pictures are made one at a time and kept in Cache Storage (`src/notes/thumbs.ts`), never in the database.
  - The page to write on is our own (`RichEditor.tsx`), the note stays Markdown. `rich.ts` turns it into the page and back, and a block nobody touched is written back letter for letter; a new Markdown sign goes there and in `Markdown.tsx` together. An editor is always drawn with `key={note.id}`; never two editors of one note on a screen.
- Notebooks outside the browser: `src/notes/mirror.ts` is one two-way engine, used by `disk.ts` (a folder on the computer, kv `cloud.notesdisk*`, device only) and `cloudBooks.ts` (the student's cloud, `Havruta/Notebooks`, off until turned on in the sync panel; `cloudPlaces.ts` has the three clouds). New notebooks, folders, notes and pages are made there at once, moves are moves, and a file moved outside keeps its note. Both sides changed = nothing is overwritten and the student chooses. Never delete a file because a note was deleted, or the other way. Google Drive shows us only files we made, and folders are never deleted there. Different from the read-only linked folders above.
- **PDF studio** (`#/pdf/f/<file>`, `#/pdf/m/<course>?u=`, `src/pdf-studio/`, `PdfPage.tsx`; all lazy): `engine/` is pure (model, ink, shapes, gestures) except `pdfFile.ts` (pdf-lib, in a worker). Marks are objects in points; `bakePdf` draws them into the PDF and embeds `havruta-annotations-v1`, and `readPdf` takes both out again, so nothing is drawn twice. `session.ts` keeps a draft after 0.8 s and writes the file when the hand rests. `disk.ts` writes to the real file only when it is still the version we know (`MyFile.disk`); otherwise the student chooses. `src/cloud/pdfs.ts` keeps PDFs that were written on as ordinary files in the cloud. Never delete a file on a disk or in the cloud from there. Text is drawn on a canvas and put in as a picture, so Hebrew is right everywhere.
  - The line under the pen (`engine/live.ts`) is on its own canvas and only its new part is drawn; the marks already there are drawn again when the pen lifts. While it moves: no React, no asking where things are (`e2e/studio-tools.spec.ts` counts both). `bake.worker.ts` runs outside the page, so nothing it imports may reach a screen or a style. On phones and tablets (under 1280px) the studio takes the whole screen.
  - Never ask for `desynchronized` on a canvas there: on real computers and tablets it made the page black while writing (a headless browser does not show it).
  - Zoom goes to 500%: the page is drawn up to a limit, and above it only the part on the screen is drawn sharp (`sharpPart`, `.ps-fine`). The size of squares and lines is `gap` in mm (`gapOf`); `fine` is still written for older versions. Pulling past the last page adds one in the same style.
- The shelf: semesters are in `src/notes/semesters.ts` (shown only from two semesters up), the notice that notebooks are kept only here is `nudgeFor` + `Nudge.tsx`, and where a note or a page is saved is said in one place, `SavedAt` in `DiskBar.tsx`. A failed save always shows there.
- Degree tree (`#/degree`, `src/pages/DegreePage.tsx`, `src/degree/plan.ts`): built from Moodle courses by semester; prerequisites only from the Technion and Tel Aviv catalogs, elsewhere by hand. The menu groups are in `NavItem.group`; tools a student can hide are in `src/modules.ts`.
- Help articles (`src/help/kb.ts`) quote button names from the screens: change both together. `tests/help.test.ts` asks real questions; add one with every new article.
- Marked files as Moodle feedback (`src/staff/attach.ts`): Moodle replaces the whole list of feedback files on save, so the ones there are read and sent again first; if that fails nothing is sent.
- The staff workspace (`staff.ws.*`, `src/staff/workspace.ts`) is written sealed with the vault key: read and write it only through `readWs`/`updateWs`. A grade is sent out of the assignment's own maximum in Moodle (`assignRules` in `attach.ts`).
- Tabs and split view (`src/workspace/`, computers and tablets from 1024px): the address bar is the pane in use. A screen reads and changes its own address through `usePane()` and its own width through `useNarrow()`, never `location.hash` or `matchMedia` directly. Something that may run only once (a live room) goes through `useClaim()`. `paneStyles.ts` makes `sm:`/`md:`/`lg:` follow the pane's width.

## Hard rules
- Never call `submit_for_grading` automatically. A draft save is fine; final submission is the student's click.
- Never put tokens, passwords, API keys or the admin nsec in the repo, `.env`, CI, logs or the UI. Never commit `.env*` secrets. Never force-push.
- Grades stay on the device. Usage counting (GoatCounter `havruta`, Cloudflare) is anonymous: no user id, no grades, no names; off in demo mode and on the owner's devices; users can turn it off.
- Don't bypass bot protection of university sites; collectors go slowly and wait out blocks.
- Be honest about what was not tested for real.
- Respect licenses of third-party code (tools/technion GPL-3.0, tools/tau MIT).

## Budgets and checks
Before every commit, all must pass:
```
npm test            # vitest
npm run check:i18n  # every string in he.json and en.json
npm run check:rtl   # logical CSS only: ms-/me-/ps-/pe-/start-/end-/text-start, never left/right, ml-/mr-
npm run build       # also tsc --noEmit
npm run check:bundle  # initial JS ≤ 480,000 B raw / 155,000 B gzip; CSS ≤ 104,000 / 19,000
```
- Keep heavy code out of the first load: `React.lazy` / dynamic `import()` (see `src/usageLazy.ts`). Prefer browser APIs over new libraries.
- First screen speed: `vite.config.ts` keeps the home screen and what a session starts right after it in one chunk (`HOME` list, group "home"); a module added there must not be needed by the landing page or lock screen. `index.html` preloads the landing (first visit) or the home screen and texts (demo), and shows an outline (`.boot-frame`) until React paints. `src/App.tsx` readies the next five screens when idle. A `?demo=` link is read in `src/demo/mode.ts` before the database opens, so there is no second page load.
- Whiteboard: `src/social/canvas.ts` is the shared model (everything from others goes through `cleanEl`), `boardTools.ts` has pages (a page = a stretch of the same board, 20,000 apart), held arrows (`from`/`to`), alignment, `recognise()` and templates, `mathBox.ts` lays out formulas for canvas and SVG, `boardPdf.ts` turns PDF pages into locked pictures. Pictures are not kept on relays.
- Every new label in both `src/i18n/he.json` and `en.json` (plural keys `_one` / `_other`).
- Never commit or push to `main`: people already use the live site, and every push there publishes it. All work goes to the `dev` branch (small commits per milestone, then `git push origin dev`). Merge to `main` only when the user explicitly asks to publish, each time anew. Commit messages end with the session's attribution lines.

## Design
**Read [`DESIGN.md`](DESIGN.md) first**: modern geometric type (Rubik headlines, IBM Plex Sans Hebrew body, no serif), Cosmic Midnight Glass in dark, Luminous Daylight in light, one box deep, a launch-grade landing in its own lazy chunk and a fast, quiet workspace. No pure black. For motion, depth, celebration and empty states, follow `.claude/skills/havruta-experiential-design/SKILL.md` (reuse its primitives; no animation libraries). Generous spacing, consistent radius (controls 8px, cards 12–16px), clear type. Desktop: vertical sidebar on the start edge. Phone: 360–430px wide with no horizontal scroll, no clipped menus, no overlapping text. Check both Hebrew (RTL) and English (LTR).

## Sharing
- Share links `#/s/...` (cheat sheet, flashcards, quiz) open with no PIN and no Moodle, also in WhatsApp's in-app browser.
- Public course feed vs. encrypted groups: never leak group content to the feed; warn before posting publicly.

## Where things are
- `src/pages/` screens, `src/components/` shared UI (`ui.tsx`, `fx.tsx` toast), `src/App.tsx` routes (hash routing `#/...`).
- `src/schedule/` timetable sources; data from the `data` branch via raw.githubusercontent.com, collected weekly by `.github/workflows/schedule-data.yml` (one job per source, each publishes itself with `tools/publish-data.sh`). Collectors in `tools/`. When GitHub's raw files don't answer, `source.ts` takes the same files from jsDelivr.
- Merging two devices: `src/sync/` (v2); v1, for a local folder or no code: `src/db/merge.ts` + `snapshot.ts`; a copy from before a merge is kept for 3 days (`src/backup/copies.ts`). The cloud backup is uploaded only when its content changed (`contentMark`), and a damaged one is replaced on the second sync that finds it so.
- Every request has a time limit (`src/util/timeout.ts`). Days are counted by the calendar (`daysOn`, `studyDay`), never by adding 24 hours: the clock changes twice a year.
- **Nothing jumps on the home screen**: every card that reads data calls `useHold(!read)` (`src/components/settle.tsx`), and `Settle` shows them together. A new home card must do the same (`e2e/solo.spec.ts` measures CLS).
- **Course grade**: `src/grades/scheme.ts` is the only place that computes it (parts that are תקף/מגן, exam sittings, minimum exam grade, the exact inverse solver, the sensitivity table). Kept in kv `grades.model.<courseId>` only once the student set it; before that `suggest()` shows a proposal and the average works from Moodle as before. Read it with `finalOf`, change it with `updateScheme` (`components/useScheme.ts`). Moodle items are sorted by name at read time; only what the student moved by hand is stored (`placed`), so a sync can't overwrite a choice.
- **Course names**: always `courseName(c)` from `src/courses/prefs.ts` (the student's own name, else Moodle's without its long number, `shortName.ts`). Never print `c.fullname` on screen. App.tsx imports only `prefsCache.ts` (first-load size).
- Landing texts used below the fold are in `LATER_KEYS` (`tools/i18n-split.mjs`) and load after the first screen. `public/haifa.html` is a redirect (`off: true` in `scripts/share-pages/build.mjs`).
- Public search pages: `public/tools/*.html` and `public/sitemap.xml` are written by `node scripts/tool-pages/build.mjs`; the calculators are in `public/tools/tools.js` (same rules as `src/grades/scheme.ts`, compared in `tests/toolPages.test.ts`). Not precached (kept after the first visit), no counting, no storage. Inside the app they are the screen `#/guides` (`ToolsPage.tsx`, an iframe that opens as a workspace tab); `frame.js` hides the invitation there, and turns it into a way back for someone who has a Havruta (`havruta.account`). Add a page only if it helps someone who never opens the app.
- Home cards are in `src/components/briefing/`, the room's signalling and connections in `src/social/signal.ts` and `peerConn.ts`, board drawing in `src/components/board/draw.ts`.
- `src/demo/` demo mode (`HavrutaDemoDB`, `isDemo()`); use it for screenshots and tests, never real data.
- `src/pages/AdminPage.tsx` owner panel (`#/admin`, needs the admin key).
- `docs/` architecture, security model, launch checklist, social content.

## Algorithms (no AI, on the device)
- Messages to the calendar: `messageIntent` says what a message asks (dates by when it was sent, "עד 11:30" is a cutoff, an optional alternative is only a remark), `calendar/extract.ts` makes one list, `calendar/applyEvent.ts` `withTargets` finds the class or assignment it is about and drops what is already there. No date in the message means no date on the card, never today. One day of a weekly class: `off` (cancelled) and `changes` on ClassSlot; read it with `classOn(c, day)`, not by hand.
- `src/algorithms/`: Hebrew text and search (`hebrewText`), what a message asks (`messageIntent`), the student's corrections (`feedback`). Also `src/mail/match.ts`, `src/moodle/recordings.ts`, `src/flashcards/fsrs.ts` (FSRS-5, checked against the published package), `src/planner/learn.ts` and `plan.ts`.
- `npm run test:algo` prints the scores; `npm test` fails below the floors. Read `src/algorithms/__benchmarks__/README.md` first: when changing a rule, write new examples before looking at what fails, and report the first score.
- `tinyNet.ts` is trained by `scripts/tiny-clf/train.mjs` and is not used by the app: `gate.test.ts` found it does not beat the rules. Do not wire it in unless the gate passes.

## Telling people what changed ("What's new")
- `src/version/`: after an update to a new release, a window opens once per device on the home screen: one improvement per screen with a real picture, and the small ones together at the end. Settings opens it again. It follows `version` in `package.json`, not the build, so ordinary deploys show nothing. Never in the demo or to a new person.
- When the owner asks to prepare a release: raise `version` (also in `package-lock.json`), add an entry on top of `releases.ts` (3 to 7 items, plain words, `pic: true` for those worth a picture, only what is really in that version) and its texts under `whatsNew` in both languages. Pictures: add the item to `scripts/whats-new/capture.mjs` and run it (demo data, he/en, light/dark, into `public/whats-new/`). `clip: true` adds a silent loop over the picture (`film` there, needs ffmpeg, under 350 KB each). `tests/whatsNew.test.ts` checks that texts and pictures are there.
- After publishing, check by hand on a device that already used Havruta: refresh, the window opens once, "הבנתי", refresh again, it stays away.
- In Hebrew write מודל, with one ו.

## Testing in the browser
`npx vite --port 5173`, then Playwright (preinstalled; in this container launch with `executablePath: '/opt/pw-browsers/chromium'` if versions differ). Set localStorage `havruta.lang=he` and sessionStorage `havruta.tour.seen=1`, click "נסו עכשיו" for demo mode. Playwright MCP is configured in `.mcp.json`; GitHub MCP is off by default (turn on with `/mcp`).

## CodeRabbit review loop
The CLI needs a CodeRabbit plan and key, which this project does not have: without them, do the same review by hand, by the same rules, and say so in the report. Rules for the reviewer are in `.coderabbit.yaml`. After a large change, on `dev`:
1. `coderabbit review --agent --base main` (or `--uncommitted` before a commit).
2. Fix only real defects: bugs, races, leaks, security and privacy, accessibility and RTL, bundle growth, broken tests. Check each finding against the code first. Skip style, naming and anything that adds a server or a heavy library.
3. `npm run verify`, then run it again. At most 4 rounds. Never push to `main` because of it.

## Dev scripts
- `npm run verify` — all 5 checks (the Stop hook asks for it after app code changes).
- `npm run dev:phone` — dev server + free HTTPS tunnel (cloudflared) + QR code, to open on a real phone.
- `npm run analyze` — build with a bundle map in `stats.html`.
- `npm run audit:pwa` — manifest, icons, shortcuts, service worker, offline start, 375px.
- Demo presets: `?demo=student`, `?demo=staff`, `?demo=empty`, `?demo=stress` (long names, many items). Only the demo DB is touched.
- `?debug=1` loads the Eruda phone console (separate chunk, not precached, never loaded otherwise).
- GitHub: use the `gh` CLI (runs, logs, variables are read-only here) rather than the GitHub MCP.
- Parallel work: `git worktree add ../havruta-wt -b <branch>`.
- "About us" screen (`#/news`): posts in `src/news/posts.json`, media in `public/news/`, both written by `node scripts/news/build.mjs` from the carousels and reels (without the Instagram-only parts).
- Notifications while closed: `src/reminders/` (extension reminders, background check, phone push by code), `extension/{reminders,watch,webpush}.js`, `NotifyCenter.tsx`. A notice never carries a grade; the Moodle key never reaches the extension's disk.
- Connecting Moodle: never a university password in Havruta. Institutions sign in on their own page, through the extension (`auth`: "sso", or `sessionOnly` for a Moodle that gives apps no key). No address goes into `src/moodle/institutions.ts` unless it was seen working or is named on official pages (`verified: false` then); an empty `baseUrl` asks the student.
- Social content: `tools/social-studio/` (see its README); reels in `scripts/reels/`; carousels: `node scripts/carousels/render.mjs --all` or `--only=02` (output in `carousels-output/`, not committed); narrated Hebrew reels: `node scripts/reels-factory/render.mjs --all` or `--only=03` (see its README, output in `reels-output/`, not committed).
- Newer social content: `scripts/social-v2/` (`capture.mjs`, `render-carousels.mjs`, `render-reels.mjs`, `kit.mjs` for the preview hub; output in `social-v2-output/`, not committed). `site.mjs` puts its carousels on top of the "About us" screen. `render-reels.mjs --all --site` and then `site-videos.mjs` do the same for its reels.
