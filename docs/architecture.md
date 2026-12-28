# Havruta architecture

Havruta is a static site (GitHub Pages) plus a browser extension. There is no Havruta server and no Havruta database. Every box below runs in the user's browser, or is a service the browser reaches directly with the user's own credentials.

Paths are relative to `src/` unless noted.

## 1. The whole picture

```mermaid
flowchart LR
  subgraph Browser["User's browser (the PWA)"]
    UI["React pages<br/>pages/, components/"]
    DB[("IndexedDB via Dexie<br/>db/db.ts")]
    Vault["Vault<br/>crypto/vault.ts"]
    Outbox["Outbox<br/>sync/outbox.ts"]
    SW["Service worker<br/>(Workbox, offline shell)"]
  end
  Ext["Browser extension<br/>extension/"]
  Moodle["Institution Moodle<br/>webservice/rest"]
  Relays["Public Nostr relays"]
  Peers["Other students' browsers<br/>(WebRTC)"]
  Cloud["User's cloud<br/>Drive / Dropbox / OneDrive / folder"]
  AI["User's AI provider<br/>Anthropic / OpenAI / Gemini"]
  Pages["GitHub Pages<br/>static files, ads manifest,<br/>moderation.json"]

  UI <--> DB
  UI <--> Vault
  UI --> Outbox --> Relays
  Ext -- "token, after user approval" --> UI
  UI -- "REST with user's token" --> Moodle
  UI <--> Relays
  UI <--> Peers
  UI <--> Cloud
  UI -- "BYOK, streaming" --> AI
  Pages --> SW --> UI
```

## 2. Local-first storage and the vault

```mermaid
flowchart TB
  PIN["PIN typed by the user<br/>(never stored)"] --> KDF["PBKDF2-SHA256, 310k"]
  KDF --> Key["AES-GCM-256 key<br/>(memory only, cleared on lock)"]
  Key --> Secrets["Vault entries<br/>Moodle tokens, AI keys,<br/>Nostr key, TURN password"]
  Admin["admin-nostr-sk<br/>(separate entry)"] -.->|"never in pairing<br/>or default backups"| Secrets
  Data[("Dexie tables<br/>courses, assignments, grades,<br/>posts, notes, cards, planner…")]
  Data -->|"every schema change is version(N+1)"| Data
  Tabs["sync/tabs.ts<br/>BroadcastChannel + Web Locks"] -->|"lock one tab, lock all;<br/>one sync at a time"| Key
```

- `db/db.ts` holds every table. Migrations only add tables or fields. Demo mode (`demo/mode.ts`) opens a separate database, `HavrutaDemoDB`, so sample data never touches real data.
- `crypto/vault.ts` is the only place keys are decrypted.

## 3. Moodle and the extension bridge

```mermaid
sequenceDiagram
  participant App as Havruta tab
  participant Ext as Extension (background.js)
  participant M as Moodle
  App->>Ext: request token (one-time nonce, Moodle URL)
  Ext->>App: approval page shows the Moodle address
  Ext->>M: open /admin/tool/mobile/launch.php (user logs in, SSO included)
  M-->>Ext: moodlemobile://token=… (signed with md5(wwwroot + passport))
  Ext->>Ext: check signature, close tab
  Ext-->>App: token, only to the tab that asked (origin + nonce checked)
  App->>App: store token in the vault
  App->>M: webservice/rest/server.php calls (courses, assignments, grades, calendar)
```

- `moodle/client.ts` makes the REST calls. `moodle/sync.ts` normalizes them into Dexie and records partial failures without dropping data. An expired token marks the account and shows a banner, and local data stays.
- Without the extension: `moodle/linkLogin.ts` (paste one link from Moodle's own page on desktop) and `moodle/pairing.ts` (encrypted QR from a connected computer, 6-digit code, 2 minutes, one use).
- Submitting for grading always needs an explicit confirmation in the UI.

## 4. Feed, groups and rooms (Nostr and WebRTC)

```mermaid
flowchart LR
  Post["Post / reply / vote / poll / report"] --> Sign["Sign with the user's Nostr key"]
  Sign --> Enc{"Group?"}
  Enc -- yes --> GE["Encrypt with the group key<br/>(key lives in the #join= link)"]
  Enc -- no --> Pub["Public course room<br/>(course hash)"]
  GE --> OB["Outbox (retry with backoff)"]
  Pub --> OB
  OB --> R["Relays"]
  R --> In["ingest() in social/nostr.ts<br/>verify, dedup, moderation filter"]
  In --> DB[("Dexie posts")]
  Room["Study room (social/rtc.ts)"] -- "signaling as encrypted<br/>ephemeral events" --> R
  Room <-- "audio / video / screen / data<br/>peer to peer, optional TURN" --> Peer["Other members"]
```

- Kanban cards (`social/kanban.ts`) and room notes (`social/blockdoc.ts`) merge per field or per line, so concurrent edits don't overwrite each other.
- Polls (`social/polls.ts`): the latest vote per key wins, and votes after the closing time are ignored.
- Staff badges: names are checked against the reader's own Moodle participant list, and a signed line in a staff profile binds a key (`social/staffKey.ts`).

## 5. Cloud backups

```mermaid
flowchart LR
  Snap["exportSnapshot()<br/>(grades and private notes sealed)"] --> Hash["SHA-256 + schemaVersion"]
  Hash --> Up["cloud/index.ts → provider"]
  Up --> C["Drive (drive.file) / Dropbox (App folder) /<br/>OneDrive (AppFolder) / local folder"]
  C --> Down["download"] --> Check{"hash and version ok?"}
  Check -- no --> Stop["stop, local data untouched"]
  Check -- yes --> Merge["two-way merge in one Dexie transaction<br/>(tombstones for deletes)"]
```

Above is v1: one file for everything. It is what a local folder and a device with no code still use, and what a first v2 sync reads (`src/sync/migrateV1.ts`, the old file stays).

**Sync v2** (`src/sync/`, Google Drive, Dropbox and OneDrive once there is a vault) keeps `Havruta/Sync/v2/` in the student's cloud:

```mermaid
flowchart LR
  Db["Dexie change<br/>(storagemutated)"] --> Box["syncOutbox<br/>4 s after the last change"]
  Box --> Stamp["local.ts: a clock (HLC) per record in syncRows"]
  Stamp --> Eng["engine.ts: read, join (merge.ts), seal, write"]
  Eng <--> Cloud["manifest.json (devices, shard versions)<br/>shards/*.enc, shards/notes/*.enc, blobs/*.enc"]
  Eng --> Ping["nostrPing.ts: 'shard X changed'"]
  Ping --> Other["other open devices pull that shard"]
```

- A write names the version it was made from (Drive: checked before and after; Dropbox `rev`; OneDrive `If-Match`). Another device was faster: read, join, try again.
- Deleted records leave a mark, kept until every active device has seen it, or 30 days.
- The same note changed on two devices: both stay (`conflictOf`), and the student decides (`NoteConflictModal.tsx`).
- `live_context` carries the focus timer, the page of each PDF and the last place. `run.ts` watches and wakes; it never runs in the demo, and staff data is in no shard.
- Devices: `devices.ts` (rename, remove, leave, new code), `office.ts` (locks itself), `RemovedNotice.tsx`.
- Tests: `tests/sync*.test.ts` (`sync5` plays five devices) and `e2e/devices.spec.ts` (two browsers, a pretend Dropbox and relay).

## 6. AI with the user's own key, and local search

```mermaid
flowchart LR
  Files["PDF / TXT / MD<br/>study/extract.ts (pdf.js, lazy)"] --> Chunks[("chunks in Dexie")]
  Q["Question"] --> BM25["study/search.ts<br/>BM25, Hebrew prefixes"]
  Chunks --> BM25
  BM25 --> Top["top passages + page numbers"]
  Top --> Cost["cost estimate shown first"]
  Cost --> LLM["llm/client.ts<br/>direct call with the user's key, streaming"]
  LLM --> Ans["answer with [n] citations → CitationPanel"]
```

Staff FAQ grouping runs `staff/pii.ts` first, so emails, phone numbers, ID numbers and participant names are removed before anything is sent.

## 7. Owner moderation without a server

```mermaid
flowchart LR
  Owner["Owner's browser<br/>#/admin, opened with the admin key"] -- "sign list, seq+1" --> R["Relays<br/>kind 30078, d=havruta-global-moderation"]
  Owner -- "download signed file" --> GH["public/moderation.json<br/>(committed to the repo)"]
  R --> App["Every app"]
  GH --> App
  App --> V{"signature by VITE_ADMIN_PUBKEY<br/>and highest seq?"}
  V -- yes --> Apply["hide posts / suspend posting<br/>(own data export always allowed)"]
  V -- no --> Drop["ignore"]
  Users["Reports, encrypted to the owner<br/>(NIP-44 + gift wrap, anonymous by default)"] --> R --> Owner
```

This is soft control: it applies only in the official app. Relays are public, and anyone can run a fork.

## 8. What v2.0 added

| Area | Code | Where the data lives |
|---|---|---|
| Timetable builder, free windows, prerequisites | `schedule/generator.worker.ts`, `freeWindows.ts`, `prereqGraph.ts` | catalogs on the `data` branch; choices in Dexie |
| Changes feed | `moodle/diffEngine.ts` | computed at sync, kept in Dexie |
| Submission quotas | `grades/quota.ts` | `grades.*` keys, sealed in backups |
| Reserve-duty dossier | `miluim/dossier.ts` | sealed by the vault, device only, never in a backup |
| Recording chapters, split study, syllabus setup | `study/chapters.ts`, `study/syllabusParse.ts`, `study/syllabusApply.ts` | Dexie; files are read on the device |
| Factor lab, course check | `staff/factor.ts`, `moodle/preflightAudit.ts` | grades in memory only |
| Office-hours queue, class pulse | `staff/live.ts` | encrypted Nostr events; the key is in the link; nothing about students is kept |
| Starter pack | `share/starter.ts` | inside the share link; import fills gaps only |
| Course reviews | `social/reviews.ts` | public Nostr events (kind 30078) by `courseKey`, signed with HMAC(user key, course), own relay connections, moderated by the owner's list |
| Course code across semesters | `courses/codeMatch.ts`, `codeOf` in `moodle/sync.ts` | Typed code, else the number found in the university's open course list (looked up only when the short name is unclear, when a course is opened), else the short name. `altKey` keeps the short name's id: read and subscribed, never posted to. Unsure matches are only suggested |
| Scholarship hours | `life/hours.ts` | `private.hours.*` keys, sealed in backups |
| Optional modules | `modules.ts` | `modules.off` |

Every one of these is loaded on demand and stays out of the first load.

## 9. Build and delivery

- `vite.config.ts`: code splitting (every page and heavy library is a dynamic import), the PWA plugin (precached app shell, runtime cache for lazy chunks, update prompt instead of a silent reload), and a Content-Security-Policy meta tag added at build time.
- `.github/workflows/pages.yml` builds and deploys to GitHub Pages. Only public values go through repository variables: cloud client IDs, `VITE_ADMIN_PUBKEY` and `VITE_CF_ANALYTICS_TOKEN`.
- `.github/workflows/schedule-data.yml` collects timetable data weekly, and `update-catalogs.yml` rebuilds the catalog index from it. Both publish to the `data` branch.
- `sync-campus-packs.yml` and `campus-health-canary.yml` keep the Campus Packs fresh and watched (section 11).
- `e2e/` holds the Playwright suite (`npm run e2e:full`); `v2-matrix.spec.ts` opens every v2 screen in 3 sizes × 2 languages × 2 themes.
- `tools/` holds the checks: `check-i18n`, `check-rtl`, `check-bundle`, `validate-ads`, and the extension packer that builds the Chromium and Firefox zips.

## 10. The assistant

`src/chat/` holds what the assistant reads and makes. `sources.ts` lists the sources of a course and picks the passages that fit the question (on the device, `study/search.ts`); `actions.ts` turns an answer into a note, cards, a quiz or a task; `history.ts` keeps conversations; `open.ts` opens the side panel (`AskPanel.tsx`) from any screen. `components/AiChat.tsx` is the conversation itself, used in the course tab, in groups and in the panel. Everything here loads on demand. In demo mode `demo/chat.ts` answers without a network.

## 11. Notion, bulk download and Campus Packs

**Notion** (`src/notes/` importer, lazy): the exported ZIP is unpacked and parsed on the device; there is no Notion API, token or proxy. **Bulk download** (`moodle/bulkDownload.ts`): five files at a time (big ones first, at most about 120 MB held in memory), streamed into one ZIP where only text is compressed; when the site answers 429 or 5xx all of them pause and try again; a file that the browser may not read is fetched by the extension, and what still fails is listed with a reason.

**Campus Packs** (`src/campus/`): `types.ts` is the contract, `registry.ts` picks the pack from the account's institution and imports only that file, `packs/*.ts` hold links and portals as plain data, `data.ts` shows the last copy of the published files at once and refreshes it behind. The whole histogram file is downloaded and searched on the device, so no server learns which course was looked up.

**What students know about a course** (`CourseInsights.tsx`) is shown inside the timetable, on My campus and in the course: past grades, averages by lecturer (`staff.ts`, from `staff.json`), reviews and Havruta's own ratings. Tel Aviv publishes grades per group, so an average there is of the lecturer's own group; elsewhere it is of the whole course in the semesters they taught, and the screen says which. Technion reviews are read live from CheeseFork's public database, one course at a time when its details open (`cfReviews.ts`); they are never copied into this repository, and writers' names are dropped.

**Colleges**: `COLLEGE_SITES` in `types.ts` lists every other institution with its web domain, and `packs/colleges.ts` holds its names and official site. A Moodle added by address is matched by that domain. They have maps, the official site, and course search where the catalog is open; tabs that would be empty are not shown. They are not in the weekly sync or the canary.

**Branch campuses** between city buildings are listed in `build.py` by a point inside each building. The houses around are nameless (`around`), and small maps carry street names (`streets`). Places the open map does not show are left out, for example 4 Palmer Gate in Haifa.

**Campus maps** (`CampusMap.tsx`, `mapData.ts`) are drawn from `public/campus-packs/<id>/map.json`, which `tools/campus-map/build.py` makes from Overture Maps (OpenStreetMap data, ODbL). Run it by hand about once a year. No map service is called and location is never requested. A building in a timetable is linked only when the match is clear.

**Deadlines from other systems**

```
#/campus ──postMessage──▶ content.js ──▶ background.js ──fetch with the student's own cookies──▶ university site
   ▲                          │  portals.js: fixed list of sites          (never another origin)
   └── title, date, link ◀── portal-engine.js: DOMParser + selectors.json
```

Items become ordinary planner rows with the id `portal:<source>:<externalId>`, so reading again never duplicates, a date the university changed is updated, a task the student deleted stays deleted, and the calendar, reminders, quick search and backups work without special code.

**Upkeep without anyone on call**

| Part | When | What happens |
|---|---|---|
| `sync-campus-packs.yml` → `tools/campus-sync/run.mjs` | Mondays | One adapter per campus, each alone. A failure, a changed shape or under half the rows keeps the last good file and marks the campus "stale" in `manifest.json`, which the app shows |
| `campus-health-canary.yml` → `canary.mjs` | Wednesdays | Links that no longer exist, open data that changed shape, selectors against `fixtures/`, and whether each Moodle address in `moodle/institutions.ts` still answers and lets apps in (`institutions.mjs`; table in the run summary, never edits the list). Two failures in a row open an issue labelled `campus-pack-drift`; it is updated when the problems change and closed on recovery |
| "Something changed?" link in the app | any time | A prefilled GitHub issue. Pages behind a login can only be watched this way |

Scheduled workflows run only from the default branch.
