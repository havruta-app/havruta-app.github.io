# Havruta · חברותא

Course-centric social learning that runs entirely in the browser. It works with Moodle, the cloud storage of the user's choice (Google Drive, OneDrive, Dropbox or a local folder) and your own AI key, and needs no backend.

> [עברית למטה](#עברית)

## What works

| Area | Status |
|---|---|
| Hebrew / English UI with full RTL/LTR switching | ✅ |
| Local-first storage (Dexie / IndexedDB) | ✅ |
| Encrypted vault: PBKDF2 (310k) → AES-GCM-256, PIN-derived and never stored | ✅ |
| Moodle: multiple institutions, connect with password or pasted token; courses, materials, assignments, deadlines | ✅ (tested against a mocked Moodle) |
| Guided assignment submission: save a draft in Moodle, then an explicit "submit for grading" confirmation | ✅ (never automatic) |
| BYOK AI: Claude (Opus 5.6 / Sonnet 5.6 / Haiku 5.5) streaming from the browser, plus OpenAI and Gemini; monthly budget and cost estimate | ✅ |
| Without an AI key: search in the material on the device, and "Copy to a free chat", which copies the chosen material with a ready question (summary, a term, exam questions, flashcards) for ChatGPT, Gemini or Claude | ✅ |
| Course feed over Nostr: signed posts, threaded replies to questions, one upvote per person, "New" / "Top" sorting, tags picked from the course's Moodle units and assignments (click a tag to filter), file attachments shared as view links from the author's Google Drive or Dropbox (encrypted end to end inside study groups), hide post or author; earlier semesters of the same course on request | ✅ (offline outbox) |
| Study groups: invite link and QR; the AES key is in the URL fragment and group posts are end-to-end encrypted | ✅ |
| **Grades**: the Moodle grade report per course (weights through categories, class average and rank when shown, feedback), a weighted average by credits with semester filter and typed grades, a "what do I need on the exam" calculator with a protective-exam option, and a notification when a grade is published (without the grade). Stored on the device; encrypted in cloud backups | ✅ |
| **Deadline reminders**: everything with a due time from the Moodle calendar (assignments, quizzes, forums…), minus submitted work and courses you teach. System notifications at chosen times (a week / 3 days / a day / 6 hours / an hour before) while the app is open; reminders missed while closed collapse into one. Export to any calendar (.ics with alarms) or Google Calendar per item, for reminders when the app is closed | ✅ |
| **Live study rooms** per group: voice (with mute), camera, screen sharing with one presenter at a time, a shared whiteboard, chat, shared notes and a shared Pomodoro timer. A WebRTC mesh; signaling goes as ephemeral Nostr events encrypted with the group key, and media/data flow peer to peer. Optional TURN server (password kept in the vault) | ✅ (tested with 2 and 3 people through a local relay) |
| Cloud of the user's choice: Google Drive, OneDrive, Dropbox, or a folder on the computer (works with iCloud / desktop sync apps). Two-way merge with version checks. With a code, the clouds sync changes within seconds, encrypted, with a list of your devices, office mode and remote removal | ✅ Folder works with no setup; the other three need a free app registration (below) |
| Ads: on-device contextual matching, "Sponsored" label, lazy loading, collapses when offline, static JSON manifest | ✅ |
| PWA with offline app shell | ✅ |
| **Browser extension**: one-click Moodle token, SSO included (`extension/`) | ✅ (tested end to end with a fake SSO Moodle) |
| **Course roles**: detects whether you teach a course (lecturer / TA) or take it; separate dashboard sections; staff badge (🎓 ✓ when bound to a key in the staff member's Moodle profile) and "verified answer" in the feed; recitation and FAQ AI tools for staff | ✅ |
| **Connect without an extension** on desktop (copy one link from Moodle's own page), and **pair a phone by QR** from a connected computer: encrypted with a 6-digit code shown next to the QR, valid for 2 minutes, usable once | ✅ (verified at the Technion and Haifa 2026) |
| **Israeli grades**: exam sittings (מועד א׳/ב׳/ג׳, last or best counts), pass / fail / exempt outcomes that count toward credits earned but not the average, and a minimum exam grade in the calculator | ✅ |
| **Personal deadline extensions** (miluim, medical, extension): your own date replaces Moodle's everywhere, including reminders and calendar export; the reason stays private and is encrypted in backups | ✅ |
| **Markdown, math and code** in posts and replies: KaTeX formulas, code blocks with a copy button, kept left-to-right inside Hebrew text; no raw HTML | ✅ |
| **Owner moderation without a server**: a signed list (hide posts, suspend posting), encrypted anonymous reports, a hidden admin panel (`#/admin`) opened only with the owner's key | ✅ (tested with a test key; not yet with live relays) |
| Anonymous usage counting on the live site only (GoatCounter: names of screens and actions from a fixed list, no cookies or user ids, can be turned off in Settings); optional home page visits with Cloudflare Web Analytics | ✅ (Cloudflare is off until configured) |
| **Demo mode**: "Try it without connecting" opens a separate database (`HavrutaDemoDB`) filled with sample Technion-style courses. Nothing is sent to relays or clouds, and leaving it deletes it | ✅ |
| **Command palette** (Ctrl/Cmd+K, or the search button): courses, deadlines, notes, cards, groups, settings and quick actions; Hebrew/English search that ignores niqqud and geresh. Keyboard: `g d` / `g c` / `g g` / `g r` / `g f` / `g s` to move between pages and `?` for the list (works on a Hebrew layout too) | ✅ |
| **Planner**: assignments outside Moodle (WebCourse, Git, lab reports) with a checklist; agenda / week / month views; a workload strip that flags crowded days; an automatic study plan worked back from deadlines, with Shabbat/weekend off, previewed before saving | ✅ |
| **Degree and grades analytics**: degree plan by semester and credit category, a "what if" average simulator (retake a course, last or best counts), an exam sensitivity table, SVG charts, print view and CSV export (Hebrew-safe in Excel, protected from formula injection) | ✅ |
| **Notebook per course**: Markdown + math + code, the last 20 versions, `[[note]]` links with backlinks, and a cheat-sheet builder (2–4 columns, font size, print/PDF) | ✅ |
| **Lecture recordings**: a collapsible card at the top of each course's materials, and its own tab, with recording and video links: Panopto, Zoom (including Haifa's mwzoom sites), Kaltura, YouTube, Vimeo, Microsoft Stream, Echo360, YuJa, Mediasite and uploaded video files, from the sections and the Panopto block. They open through Moodle in the browser, using your Moodle sign-in there | ✅ (not yet checked on a live course) |
| **Course groups**: a groups card on each course's feed tab. A group can be open to the whole course (announced, sealed, in the course room on the relays; anyone with the course in Havruta joins with one tap) or private (invite link / QR only). The creator can open or close it later | ✅ (not yet checked between two real devices) |
| **Share study items by link**: a cheat sheet, a flashcard deck or a quiz goes into one WhatsApp link (compressed into the link itself, no server) or, when it is too large for that, a short link to a copy kept encrypted on the Nostr relays (signed by a throwaway key; the key to open it is only in the link; relays may drop it in time) or a `.havruta.json` file. The link opens without a PIN or Moodle: print the sheet, practise the cards, take the quiz and challenge friends. "Save to my Havruta" keeps it, after a quick setup for new users | ✅ (not yet checked on iPhone / the WhatsApp browser) |
| **Personal courses without Moodle**: create a course by name and use notes, cheat sheets, flashcards and quizzes in it. Kept on the device and in backups; deleting one is synced. Moodle can be connected any time | ✅ |
| **Syllabus tracker**: topics from the Moodle course outline plus your own, status per topic and a readiness meter before the exam | ✅ |
| **Flashcards**: spaced repetition (FSRS-5, fitted to the student on the device after 100 answers), cloze (`{{c1::…}}`), a "the exam is tomorrow" cram mode that leaves the schedule alone, Anki TSV/CSV import and export | ✅ |
| **Focus timer**: 25/5, 50/10, 90/20 or custom, a soft sound made in the browser, a study log per course and a 90-day heatmap (on the device only) | ✅ |
| **Course materials with AI**: PDF/TXT/MD indexed on the device; ask with citations ([file, p. X]) that open the source passage; flashcards and practice quizzes from the material; cost shown before sending | ✅ |
| **AI assistant**: choose what it may read (course files, notes, staff announcements, syllabus, due dates; grades and, in groups or staff courses, personal notes start off), see the size and estimated cost before sending; numbered sources that open the exact page, note or message; turn an answer into a note, a formula sheet, flashcards, a quiz or a calendar task; saved conversations (on the device, sealed in backups); without a key, a search over the same material | ✅ (tested with sample answers; not yet with every provider's real key) |
| **Notebook editing**: toolbar with undo and redo, lists that continue by themselves, live preview; what was typed right before a refresh is kept | ✅ |
| **Flashcards**: add many at once, edit in place, keyboard grades and phone swipes, take back a grade, "exam tomorrow" mode | ✅ |
| **Groups**: an encrypted task board (to do / writing / review / ready) for exam preparation, polls (also in the public feed, one vote per key) and shared room notes that merge line by line | ✅ (tested with 2–3 browsers through a local relay) |
| **Outbox**: every post, vote and report waiting to be sent, with retry, copy and delete; waits grow between tries | ✅ |
| **Staff tools** (staff courses only): a course grade snapshot (median, quartiles, spread, missing) kept in memory only, FAQ grouping with names and IDs removed before AI, and office-hour slots with an `.ics` and a bilingual announcement | ✅ (grade snapshot not yet tried with a real staff account) |
| **Reliability**: tabs stay in step (lock one, all lock), a recovery screen on errors with an emergency encrypted backup, a storage meter, and an "update ready" banner instead of a surprise reload | ✅ |
| **Tabs and split view** (computers): Ctrl-click opens a tab, Alt-click opens beside the current screen, a divider to drag, live data on both sides, kept after a refresh | ✅ |
| Light / dark / system theme, compact density, phone bottom bar with counters, WhatsApp sharing (with a warning for group invites) | ✅ |

### Notion, bulk download and Campus Packs

Tried in demo mode and automated tests, not yet with a real Notion account, a real course download or a real university login.

| What | Where |
|---|---|
| **Notion without a server**: import an exported ZIP or Markdown into a course's notebook (formulas, toggles and tables kept, toggles become flashcards); export deadlines as a Notion-ready CSV; copy a note for Notion; one external notebook link per course | Course → Notebook, Calendar, course header |
| **Download all course files as one ZIP**, in folders by section, by file type and with sizes; PDFs open in a tab instead of downloading. Files that a Moodle site blocks go through the extension | Course → Materials |
| **Campus Packs** for the Technion, Tel Aviv, the Hebrew University, Ben-Gurion and Haifa: course search with past grades, lecturers and reviews, a campus map drawn in the app, the official sites, grade statistics of past semesters (Technion and Tel Aviv, from open sources; the other three have none yet), and deadlines from systems outside Moodle through the extension. Each student loads only their own pack | My campus (`#/campus`) |

### New in v2.0

Not yet tried on a real course or between real devices unless noted. Everything opens in demo mode (`?demo=student`, `?demo=staff`).

| For | What |
|---|---|
| **Timetable** | A conflict-free timetable builder with preferences (runs in a worker), free windows shared by link, a prerequisites tree, and importing a course catalog by hand for institutions without an open one |
| **Students** | "What changed since the last sync" feed; submission quotas (required count, lowest scores dropped); a reserve-duty (miluim) dossier that stays encrypted on the device; recording chapters; PDF beside notes; course setup from a syllabus file; partner mode for assignments; an appeal letter builder |
| **Teaching staff** | Factor lab (grades in memory only, erased with the tab); a bank of grading comments; a live office-hours queue and a class pulse by QR, no account needed; a course check before the semester; clarification announcements from answered questions |
| **Community** | Course starter pack by link (weights, rules, exam dates, topics, links; nothing personal; importing never overwrites what you set); course reviews and tips shared by all semesters, signed with a separate key per course, with an optional range of the final grade where no grades are published (a chart from 5 students); scholarship and volunteering hours with a monthly report |

Staff tools, course reviews and the hours tracker can be switched off in Settings → Institution and courses.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run build      # static site in dist/
npm run check:i18n # Hebrew and English keys match, no empty values
npm run check:rtl  # no left/right-only CSS classes
npm run check:bundle # first-load size budget (run after build)
npm run validate:ads # the ads manifest
```

How the parts fit together: [`docs/architecture.md`](docs/architecture.md).

## Setup you do once

All three cloud registrations are free. Each one gives a public ID (not a secret), which you put in a repository variable (Settings → Secrets and variables → Actions → Variables) so every visitor gets it. A user can also paste their own ID under Settings → Sync and devices → Cloud sync.

1. **Google Drive** → variable `GOOGLE_CLIENT_ID`. In Google Cloud Console: create a project, enable the **Google Drive API**, configure the OAuth consent screen (External; scope `drive.file`), then Credentials → OAuth client ID → *Web application* with the authorized JavaScript origin `https://havruta-app.github.io`. The `drive.file` scope only lets Havruta see files it created, in a "Havruta" folder. For "sync to Google Calendar", also enable the **Google Calendar API** and add the scope `calendar.app.created` (it only touches the one calendar Havruta creates).
2. **Dropbox** → variable `DROPBOX_APP_KEY`. In the Dropbox App Console: Create app → Scoped access → **App folder**. Permissions: `files.content.read`, `files.content.write`, `account_info.read`, and `sharing.write` (needed for file attachments in the feed). Redirect URI: `https://havruta-app.github.io/`. Enable "Allow public clients (Implicit Grant & PKCE)". Copy the App key.
3. **Microsoft (OneDrive and Outlook mail)** → variable `MSAL_CLIENT_ID`. In Microsoft Entra: App registrations → New → *Accounts in any organizational directory and personal Microsoft accounts* → platform **Single-page application**, redirect URI `https://havruta-app.github.io/`. API permissions: delegated `Files.ReadWrite.AppFolder`, `Mail.ReadWrite`, `Mail.Send` and `User.Read`.
4. **Hosting**: the workflow in `.github/workflows/pages.yml` deploys to GitHub Pages on every push to `main` and passes the variables to the build.
5. **Owner moderation (optional)** → variable `VITE_ADMIN_PUBKEY`: the owner's **public** Nostr key (`npub…` or hex). The private key stays in the owner's password manager. Leave it empty and all owner features are off.
6. **Visit counting (optional)** → variable `VITE_CF_ANALYTICS_TOKEN`: the token from a Cloudflare Web Analytics site.

Step-by-step instructions for everything that has to be done by hand: [`docs/MANUAL_LAUNCH_CHECKLIST.md`](docs/MANUAL_LAUNCH_CHECKLIST.md). How each part is protected: [`docs/security-model.md`](docs/security-model.md).

The **folder on this computer** option needs no registration. It uses the File System Access API (Chrome / Edge on desktop). Pointing it at an iCloud Drive, Google Drive or Dropbox desktop folder gives cloud sync through the desktop app.

## Browser extension (Moodle token in one click)

`extension/` is a Chrome / Edge / Firefox extension (Manifest V3). On Havruta's Connect page, once it is installed, the user picks the university and connects:

1. The extension opens an approval page that shows the Moodle address. The user clicks Allow, and Chrome asks for permission for that one site only.
2. The tab opens Moodle's own mobile-login page (`/admin/tool/mobile/launch.php`), the same page the official Moodle app uses. The user logs in there as usual, SSO included.
3. Moodle answers with `moodlemobile://token=…`. The extension checks Moodle's signature (`md5(wwwroot + passport)`), closes the tab, and passes the token **only** to the Havruta tab that asked.

From version 0.8.0 it can also read deadlines from a university system the student connects on the My campus screen (Webcourse, WebWork and others). Which sites may be read is fixed inside the extension and each needs its own approval; the list of selectors is refreshed from this site but is data only. Only a title, a date and a link reach Havruta.

The extension keeps no token, sends nothing anywhere else, and runs its bridge script only on Havruta pages.

**Install:** one click from the [Chrome Web Store](https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo) (Chrome, Brave, Arc), [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/iaeccconmecafdjdhommklnacieoopig) or [Firefox Add-ons](https://addons.mozilla.org/addon/havruta-moodle-connector/) (Firefox 140+), and updates arrive automatically. The Connect page has the button and turns green once the extension is detected; if it doesn't within a few seconds, refresh the page. For developers and networks that block the store there is a manual install: download `havruta-extension.zip` → unzip → `chrome://extensions` → Developer mode → **Load unpacked** (remove the store copy first). A Firefox build (`havruta-extension-firefox.zip`) is made by the same script. Chrome, Edge and Firefox all have 0.12.1, the same as this repo. An older copy keeps working: a feature that needs a newer version says so instead of failing. Store steps are in [`docs/free-extension-stores.md`](docs/free-extension-stores.md).

If you host Havruta somewhere else, add that address to `content_scripts.matches` in `extension/manifest.json` and to `APP_ORIGINS` in `extension/background.js`.

## Course roles

Havruta asks Moodle for *your* roles in each course (`core_user_get_course_user_profiles`). If that fails, it falls back to the course administration options: someone who can edit the course or open the gradebook counts as staff. Roles are classified in `src/moodle/roles.ts`. That file covers Moodle's defaults and common Hebrew custom role names (מרצה, מתרגל/ת, עוזר/ת הוראה, בודק/ת). Add your institution's role names there if needed.

**Staff badges in the feed:** a staff member's post carries their Moodle name. Each reader's Havruta checks that name against the reader's *own* Moodle participant list for the course, and shows the 🎓 badge only if the name is listed as teaching staff. This blocks people who aren't staff. To stop someone copying a real staff member's name, staff paste a signed line (shown in the course feed) into the description of their Moodle profile. Havruta reads it only from profiles listed as staff, checks the signature, and then shows 🎓 ✓ on posts signed by that key and a warning on a staff name posted with another key. Where an institution hides profile descriptions, the badge stays name-based.

**Courses across semesters:** besides the per-semester room id, each course gets an id from its code without the year and semester (`canonicalCode` in `src/crypto/hash.ts`). Public posts carry both, so the past-exams tab shows every year and the feed can include earlier semesters. If the automatic code is wrong for a course, fix it in the past-exams tab; everyone needs the same code to share the archive.

## Why connecting can't be fully automatic

Moodle deliberately gives tokens only to its official app: `launch.php` redirects to the `moodlemobile://` scheme, which is the default `forcedurlscheme`. Students usually can't see "Security keys" either, because only managers have `moodle/webservice:createtoken` by default. A web page can't read another site's redirect, so a browser extension, or the institution's cooperation, is required. The extension installs in one click from the Chrome Web Store. For a zero-click login, the university's Moodle admin would need to partner with Havruta.

## Known limits

- **SSO universities** (most in Israel): the password login does not work there. On desktop, "Connect without an extension" copies the link from Moodle's own page; on phones, pair from a computer by QR. Moodle sites older than 4.4 that log the app in "inside the app" (like Haifa 2025), and sites that turned off mobile access, can't be connected that way. They connect through the browser extension (0.9.0 and up), in **session mode**: it reads the site with the login of that browser, on that computer only. Session mode is read-only (submitting is done in Moodle), some details may be missing on sites with an unusual theme, and when the university's login ends for good you log in again. The phone gets this data from your own cloud backup.
- **Moodle CORS**: `webservice/rest/server.php` allows browser calls. `login/token.php` and `webservice/upload.php` may not on older sites. In that case use the proxy.
- **Nostr relays** are public. Course rooms are only as private as the course hash. Group posts are encrypted with a random key. Public course posts are encrypted too, but with a key anyone can work out from the institution and the course number: that hides them from passers-by and search pages, not from someone who tries. Posts from earlier versions are plain.
- **Owner moderation is soft control:** it applies in the official app only. Relays may keep hidden posts, anyone can read them with another client, and a blocked user can make a new key. A suspended user always keeps access to their own data and exports.
- Institution URLs marked "not verified" in `src/moodle/institutions.ts` were not tried with a real account. A weekly check asks each one if it answers (`npm run check:institutions` does it now); on the Connect page such an address is checked live, can be replaced by pasting your own, and offers a ready GitHub issue when it does not answer.
- First load is ~464 KB of JavaScript (~150 KB gzipped), plus ~10 KB of texts for the first screen; `npm run check:bundle` fails the build above 480 KB / 155 KB. Pages, languages, Nostr, cloud, the AI SDKs, MSAL, KaTeX, pdf.js, the planner, notebook, staff tools and admin panel load on demand. React and Dexie alone are about 330 KB, so going much lower would mean replacing them.
- File attachments in the public feed are view links: anyone with the link can open the file. In study groups files are encrypted by default; from Dropbox they open in one click; from Google Drive in one click on a computer with the extension (0.10.0+), and otherwise the receiver downloads the `.hvenc` file and picks it.
- Voice and video in the live room are not stored. The shared notes, the chat (last 200 messages, up to 90 days) and the whiteboard (except pictures drawn into it) are kept for the group: on the devices that were there and as encrypted copies on the relays.
- Taking a member out of a group (its creator only) stops new messages from reaching them; what they already received stays with them.
- Dropbox attachments need the `sharing.write` permission on the Dropbox app (App Console → Permissions); users who connected before it was added get a "Reconnect Dropbox" button when they attach a file.
- Large share links live on public relays. Whoever opens one puts it back on the relays that dropped it, so a link nobody opens for a long time may still disappear.
- Study rooms are a full mesh: cameras work up to 6 devices. Above that they go off by themselves and voice, one shared screen, the board and chat go on; about 12 is a sensible limit (worked out, not yet tried with 12 real people). Without a TURN server, some networks (often university Wi-Fi) block direct connections: then the board, timer, notes and chat go through the relays, encrypted, and voice, camera and screen sharing don't work.
- Demo mode is sample data only: it never connects to Moodle, relays or clouds.
- Moodle ends every connection after a time the university sets (12 weeks by default), and on a password change. On a computer with the extension (0.11.0+) it renews by itself as long as the university does not ask for a login. On a phone, or without the extension, the student reconnects.
- Reminders: Havruta has no server, so while it is closed notifications come from what the student connects: Google Calendar (deadlines, on any phone), and the extension on a computer with the browser open (0.10.0+: deadlines, new grades and assignments, also sent encrypted to the phone). With the computer off, a new grade is seen only when Havruta is opened. The background check does not cover a Moodle that gives no key (session mode). On iPhone, notifications need the app on the Home Screen (iOS 16.4+).
- Staying connected to the cloud: Google gives a web page access for about an hour, and with no server it is renewed with one quick click (a reload does not ask again). Dropbox stays connected after one sign-in. OneDrive asks to sign in again now and then.
- OneDrive and Outlook mail work with personal Microsoft accounts. University Microsoft 365 accounts usually need the institution's IT to approve the app (admin consent); until then, a folder inside the OneDrive desktop folder works for backup, and university mail can be forwarded to a personal account. The app says so when it meets the block. The extension does not read Outlook on the web: it would break with every redesign and need another permission.

---

## License

Havruta is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).
Anyone may use, study and change it. Whoever runs a changed copy for others, including as a website, must publish their full source code under the same license.
The name "Havruta / חברותא" and its logo are not covered by the license: a copy must use a different name.

Included third-party code keeps its own license:
- `tools/technion/`: GPL-3.0, from technion-sap-info-fetcher.
- `tools/tau/`: MIT, from tau-tools (Arazim Project).

## עברית

**חברותא** היא פלטפורמת למידה חברתית שבנויה סביב הקורסים ורצה כולה בדפדפן. היא מתחברת ל-Moodle, לענן שהמשתמש בוחר (Google Drive, OneDrive, Dropbox או תיקייה במחשב) ולמפתח AI אישי, ואין לה שרת.

**מה יש בפנים:**
- חיבור ל-Moodle של כמה מוסדות (בדיקה ראשונה בטכניון ובאוניברסיטת חיפה), כולל צימוד הטלפון מהמחשב בקוד QR.
- מטלות ותזכורות, כולל דחיות אישיות (מילואים, מחלה), ייצוא ליומן ומנוי ליומן חי.
- ציונים: ממוצע משוקלל לפי נ״ז, עובר/פטור, הרכב הציון של כל קורס (תרגילי בית, מבחן אמצע ורכיבים אחרים, כל אחד מגן או תקף, ומועדים א׳/ב׳/ג׳), חישוב "כמה צריך במבחן" עם ציון מעבר מינימלי, סימולטור "מה אם", טבלת רגישות וייצוא CSV שנפתח נכון ב-Excel.
- מתכנן שבועי עם מטלות מחוץ ל-Moodle, מפת עומס ותכנית למידה אוטומטית, וטיימר פוקוס.
- בניית מערכת שעות מהקטלוג של הטכניון, תל אביב, בן גוריון, חיפה ומוסדות נוספים (מתעדכן לבד כל שבוע), כולל ייבוא השיעורים ומועדי המבחנים ליומן.
- דואר Outlook לפי קורס, וגיבוי וסנכרון ל-Google Drive, Dropbox, OneDrive או תיקייה במחשב.
- מחברת לכל קורס (Markdown, נוסחאות, קוד, קישורי `[[פתק]]`) ובונה דף נוסחאות להדפסה.
- כרטיסיות זיכרון עם חזרה מרווחת, Cloze, מצב "המבחן מחר", הוספה של כמה בבת אחת, דירוג מהמקלדת או בהחלקה, וייבוא/ייצוא Anki.
- עוזר AI במפתח שלכם: בוחרים מה הוא קורא (קבצים, פתקים, הודעות סגל, סילבוס, מועדים), רואים עלות משוערת לפני השליחה, ומקבלים מקורות שנפתחים בעמוד המדויק. מכל תשובה אפשר ליצור פתק, דף נוסחאות, כרטיסיות, קוויז או משימה ביומן. בלי מפתח אפשר לחפש באותו חומר.
- גם בלי מפתח AI: חיפוש בחומר על המכשיר, ו"להעתיק לצ'אט חינמי", שמעתיק את החומר עם שאלה מוכנה ל-ChatGPT, ל-Gemini או ל-Claude.
- פיד קורס, מבחני עבר ושחזורים, קבוצות מוצפנות עם לוח משימות וסקרים, וחדרי למידה חיים עם קול, וידאו, שיתוף מסך ולוח ציור.
- **Notion בלי שרת:** ייבוא קובץ ZIP או Markdown למחברת של הקורס, ייצוא מועדים ל-CSV שמתאים ל-Notion, והעתקת פתק ל-Notion.
- **הורדת כל קבצי הקורס ב-ZIP אחד**, מסודר לפי יחידות. קובצי PDF נפתחים בלשונית במקום לרדת.
- **חבילות קמפוס** לטכניון, תל אביב, העברית, בן-גוריון וחיפה: קישורים, ציוני קורסים מסמסטרים קודמים (כרגע רק לטכניון ולתל אביב, ממקורות פתוחים), ומועדים ממערכות שאינן Moodle דרך התוסף. עוד לא נבדק מול חשבון אמיתי.
- **חדש ב-v2.0, לסטודנטים:** יומן שינויים מאז הסנכרון האחרון, מכסות הגשה עם זריקת הציון הנמוך, תיק מילואים מוצפן שלא יוצא מהמכשיר, פרקים בהקלטות, PDF לצד הסיכום, הגדרת קורס מתוך הסילבוס, מצב הגשה בזוג וניסוח ערעור.
- **חדש ב-v2.0, במערכת השעות:** בנייה אוטומטית לפי העדפות, חלונות זמן משותפים בקישור, עץ קדמים וייבוא קטלוג ידני.
- **חדש ב-v2.0, לסגל:** סימולטור פקטור (בזיכרון בלבד), בנק הערות לבדיקה, תור חי לשעות קבלה, מד דופק לכיתה, בדיקת קורס לפני הסמסטר והודעת הבהרות.
- **חדש ב-v2.0, בקהילה:** חבילת פתיחת קורס בקישור, דירוג קורסים וטיפים בלי שם, ומעקב שעות מלגה עם דוח חודשי. את כלי הסגל, הדירוגים ומעקב השעות אפשר לכבות בהגדרות.
- כלים לצוות ההוראה: תמונת מצב של ציוני הקורס (בזיכרון בלבד), קיבוץ שאלות נפוצות בלי פרטים מזהים, ושעות קבלה.
- מצב הדגמה בלחיצה אחת, בלי חיבור ובלי לשמור כלום.

**הרצה מקומית:** `npm install`, ואז `npm run dev`. כל הבדיקות בפקודה אחת: `npm run verify` (בדיקות יחידה, תרגום, RTL, בנייה ותקציב גודל). בדיקות דפדפן מלאות: `npm run e2e:full`.

**הגדרה חד-פעמית (פעם אחת לכל האתר, לא לכל משתמש):**
1. **Google Drive** ← משתנה `GOOGLE_CLIENT_ID`. ב-Google Cloud Console: פרויקט חדש, הפעלת **Google Drive API**, מסך הסכמה (External, הרשאה `drive.file`), ואז Credentials ← OAuth client ID ← *Web application* עם הכתובת `https://havruta-app.github.io` ב-Authorized JavaScript origins. לסנכרון ליומן Google מוסיפים גם את ההרשאה `calendar.app.created` ואת **Google Calendar API**.
2. **Dropbox** ← משתנה `DROPBOX_APP_KEY`. ב-App Console: Create app ← Scoped access ← **App folder**. הרשאות: `files.content.read`, `files.content.write`, `account_info.read` ו-`sharing.write` (לצירוף קבצים לפיד). Redirect URI: `https://havruta-app.github.io/`. מפעילים "Allow public clients".
3. **OneDrive ודואר Outlook** ← משתנה `MSAL_CLIENT_ID`. ב-Microsoft Entra: App registration לחשבונות אישיים ומוסדיים, פלטפורמת *Single-page application* עם הכתובת של האתר, והרשאות Graph: `Files.ReadWrite.AppFolder`, `Mail.ReadWrite`, `Mail.Send`, `User.Read`.
4. "תיקייה במחשב" עובדת בלי שום הגדרה (Chrome ו-Edge במחשב).

**תוסף הדפדפן:** מותקן בלחיצה אחת מ-[Chrome Web Store](https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo) (כרום, Brave ו-Arc), מ-[Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/iaeccconmecafdjdhommklnacieoopig) או מ-[Firefox Add-ons](https://addons.mozilla.org/addon/havruta-moodle-connector/) (Firefox 140 ומעלה), והעדכונים מגיעים לבד. אם הדף לא מזהה את התוסף תוך כמה שניות, מרעננים אותו. למפתחים ולרשתות שחוסמות את החנות יש התקנה ידנית: מורידים את `havruta-extension.zip`, פותחים, נכנסים ל-`chrome://extensions`, מפעילים מצב מפתח ובוחרים **Load unpacked** (קודם מסירים את העותק מהחנות). בכרום, ב-Edge וב-Firefox יש 0.12.1, כמו כאן. גם גרסה ישנה ממשיכה לעבוד: מה שדורש גרסה חדשה יותר אומר זאת במקום להיכשל. התוסף לא שומר ולא שולח שום דבר, ומעביר את הטוקן רק ללשונית של חברותא שביקשה אותו.

**מגבלות שכדאי להכיר:**
- באוניברסיטאות עם הזדהות מוסדית (SSO), כמו רוב האוניברסיטאות בארץ: במחשב מתחברים בלי תוסף (מעתיקים קישור אחד מ-Moodle) או עם התוסף בלחיצה אחת. בטלפון מצמדים מהמחשב בקוד QR. אתרי Moodle ישנים מגרסה 4.4 (כמו חיפה 2025), ואתרים שכיבו את הגישה לאפליקציות, מתחברים דרך התוסף (מגרסה 0.9.0) ב**מצב סשן**: קריאה בלבד, עם ההתחברות של הדפדפן במחשב הזה. ההגשה נעשית ב-Moodle, ובאתרים עם עיצוב חריג ייתכנו פרטים חסרים.
- כתובות המוסדות שמסומנות "לא אומתו" עוד לא נבדקו מול חשבון אמיתי. בדיקה שבועית שואלת אם הן עונות, ובמסך החיבור הכתובת נבדקת במקום ואפשר להחליף אותה.
- הפוסטים הציבוריים בפיד מוצפנים, אבל במפתח שאפשר לחשב ממספר הקורס ומהמוסד: זה מסתיר אותם מעוברי אורח וממנועי חיפוש, לא ממי שמתאמץ. פוסטים מגרסאות קודמות לא הוצפנו. הפוסטים והקבצים בקבוצות מוצפנים במפתח אקראי. קובץ מוצפן מ-Dropbox נפתח בלחיצה; מ-Google Drive בלחיצה רק במחשב עם התוסף (מגרסה 0.10.0), ובלעדיו מורידים את הקובץ ובוחרים אותו.
- קישורי שיתוף גדולים נשמרים בשרתי Nostr ציבוריים. מי שפותח קישור מחזיר אותו לשרתים שמחקו אותו, אבל קישור שאף אחד לא פותח זמן רב עלול להיעלם.
- המודרציה של בעל הפרויקט פועלת רק באפליקציה הרשמית. שרתי Nostr ציבוריים עשויים לשמור פוסטים מוסתרים. משתמש מושעה תמיד יכול לגשת לנתונים שלו ולייצא אותם.
- חדרי למידה הם רשת מלאה: מצלמות עובדות עד 6 מכשירים. מעבר לזה הן נכבות לבד, והקול, שיתוף מסך אחד, הלוח והצ'אט ממשיכים. כ-12 הוא גבול סביר (לפי חישוב, עוד לא נוסה עם 12 אנשים). בלי שרת TURN, חלק מהרשתות (הרבה פעמים Wi-Fi של אוניברסיטאות) חוסמות חיבור ישיר: אז הלוח, הטיימר, הסיכום והצ'אט עוברים מוצפנים דרך שרתי ההודעות, וקול, מצלמה ושיתוף מסך לא עובדים.
- Moodle מסיים כל חיבור אחרי תקופה שהאוניברסיטה קבעה (12 שבועות כברירת מחדל), וגם בשינוי סיסמה. במחשב עם התוסף (0.11.0 ומעלה) החיבור מתחדש לבד, כל עוד האוניברסיטה לא דורשת התחברות. בטלפון, או בלי התוסף, מתחברים מחדש.
- תזכורות: לחברותא אין שרת, אז כשהיא סגורה ההתראות מגיעות ממה שהסטודנט חיבר: יומן Google (הגשות ומבחנים, בכל טלפון), והתוסף במחשב עם דפדפן פתוח (מגרסה 0.10.0: הגשות, ציונים ומטלות חדשים, גם בהתראה מוצפנת לטלפון). כשהמחשב כבוי, ציון חדש מתגלה רק בפתיחת חברותא. הבדיקה ברקע לא מכסה Moodle שלא נותן מפתח (חיבור דרך הדפדפן). באייפון צריך להוסיף את האפליקציה למסך הבית (iOS 16.4 ומעלה).
- החיבור לענן: Google נותן לאתר גישה לשעה בערך, ובלי שרת מחדשים אותה בלחיצה מהירה אחת (רענון של הדף לא מבקש שוב). ב-Dropbox מתחברים פעם אחת ונשארים מחוברים. OneDrive מבקש מדי פעם להתחבר שוב.
- חשבונות Microsoft 365 של אוניברסיטה צריכים בדרך כלל אישור של מחלקת המחשוב כדי להתחבר ל-OneDrive ולדואר. כשזה קורה חברותא אומרת זאת ומציעה דרך אחרת: Google Drive, ‏Dropbox או תיקייה במחשב, והעברת הדואר לחשבון פרטי.
- הטעינה הראשונה היא כ-464KB של JavaScript (כ-150KB דחוס), ועוד כ-10KB של טקסטים למסך הראשון. כל השאר נטען לפי הצורך.

**משתנים במאגר (Settings → Secrets and variables → Actions → Variables):**
- `GOOGLE_CLIENT_ID`, `DROPBOX_APP_KEY`, `MSAL_CLIENT_ID`: חיבורי הענן.
- `VITE_ADMIN_PUBKEY` (לא חובה): המפתח **הציבורי** של בעל הפרויקט, להפעלת המודרציה. המפתח הפרטי נשמר רק אצלכם, במנהל סיסמאות.
- `VITE_CF_ANALYTICS_TOKEN` (לא חובה): ספירת ביקורים עם Cloudflare Web Analytics, בלי עוגיות.

כל הפעולות הידניות שנשארו מרוכזות ב-[`docs/MANUAL_LAUNCH_CHECKLIST.md`](docs/MANUAL_LAUNCH_CHECKLIST.md), מודל האבטחה ב-[`docs/security-model.md`](docs/security-model.md), והארכיטקטורה ב-[`docs/architecture.md`](docs/architecture.md). תנאי השימוש ומדיניות הפרטיות נמצאים באתר עצמו (`terms.html`, `privacy.html`).

### רישיון

חברותא היא תוכנה חופשית תחת רישיון [GNU AGPL v3.0](LICENSE). מותר להשתמש בה, ללמוד ממנה ולשנות אותה. מי שמפעיל גרסה משונה עבור אחרים, גם כאתר, חייב לפרסם את כל קוד המקור שלו תחת אותו רישיון.
השם "חברותא" והלוגו אינם חלק מהרישיון: גרסה אחרת חייבת להשתמש בשם אחר.
