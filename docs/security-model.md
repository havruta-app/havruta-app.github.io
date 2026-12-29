# Havruta security model

Havruta has no server. Everything runs in the student's browser, and the only parties it talks to are the ones the student chose: their institution's Moodle, their cloud storage, their AI provider, public Nostr relays, and GitHub Pages, which serves the static files. This page lists what each part protects, how it does it, and what it does **not** protect against.

## 1. The vault (tokens and keys on the device)

- **What it holds:** Moodle tokens (`moodle:<account>`), AI keys (`llm:*`), the Nostr identity (`nostr:sk`), the TURN password (`turn`) the Dropbox sign-in (`cloud:dropbox:refresh`) and, on the owner's device only, the admin key (`admin-nostr-sk`).
- **How:** a random AES-GCM-256 data key encrypts every secret. That key is wrapped with a key derived from the PIN by PBKDF2-SHA256 (310,000 iterations, random salt). The PIN is never stored. The data key is held in memory only while the vault is open, unless the student chose the next option.
- **Remember on this device (optional, off by default):** the data key is also stored in IndexedDB (`vault.device`), sealed with a non-extractable AES-GCM key that the browser keeps for this site. A reload then opens without the PIN. It gives up the protection against someone who holds the unlocked device or copies the whole browser profile. Not offered in office mode. "Log out" clears it at once (a flag in `localStorage` decides, so a closed page cannot leave it on), and the next entry needs the PIN. It never goes into a backup or a QR.
- **Recovery key (optional):** wraps the same data key a second time under a random recovery code. The code is shown once and never stored.
- **Not protected against:** malware or a malicious extension on the unlocked device, and a weak PIN against someone who copies the IndexedDB files and tries PINs offline.

## 2. Cloud backups

- The backup file holds courses, posts, groups and preferences.
- **Sealed sections:** grades (`grades.*`) and private notes such as personal deadline overrides and their reasons (`private.*`) are encrypted with the vault before upload. The cloud provider sees ciphertext only.
- **Vault backup (optional):** the encrypted vault blob, which still needs the PIN to open.
- **Not sealed:** everything else, including each group's symmetric key, is plain JSON in the student's own cloud folder. Whoever opens that cloud account can read it.
- **Notebooks as files (off by default):** when turned on in the notebooks' sync panel, notes, written pages and files are kept as ordinary, readable files in `Havruta/Notebooks` in the same account. They are not sealed, so they open in other programs. In Google Drive each file also carries the random id of its note (`appProperties.havrutaId`, seen only by Havruta), so no device takes it for a new one. What is deleted in Havruta goes to the cloud's own trash.
- **Two devices, two codes:** a vault is recognised by its first salt (`meta.id`). When the cloud holds a vault or sealed grades made with another code, sync leaves both exactly as they are and shows `JoinVault`: entering that code re-seals this device's secrets under the shared key (`adopt` in `src/crypto/vaultJoin.ts`). Replacing them needs an explicit confirmation.
- **Google sign-in:** Google gives a page an access token for about an hour and no way to renew it without a window. The token, its permissions and the account's address are sealed with the vault's key under `cloud.gdrive.access` on this device only, so a reload doesn't ask again once the code is entered (`src/cloud/gdrive.ts`). With no vault it stays in memory. In office mode it is kept, sealed, only in the tab's `sessionStorage`, and locking deletes it. It is also deleted when Google refuses it, on disconnecting, and when the device is left or removed. Renewing needs a click and must return the same account, or nothing is sent.
- **Never in a backup:** the admin key (`admin-*`), device-local settings (cloud sign-in, reminder state, pairing nonces).
- **Merge safety:** tombstones stop deleted items from coming back. A backup from a newer schema version is refused rather than merged.

### Sync between devices (v2)

With Google Drive, Dropbox or OneDrive and a vault, the above is replaced by files under `Havruta/Sync/v2/` (`src/sync/`). The points above still hold for a local folder, for a device with no code, and for the v1 file, which stays in the cloud as it was until the student has it deleted.

- **Sealed:** every shard and file is AES-GCM-256 with a key derived (HKDF) from the vault's key, with the shard's name and version bound to it.
- **Readable by whoever opens the cloud account:** `manifest.json` (device names, kinds, office mode, sync times, shard names including note ids) and file sizes and times. The vault shard's header holds the wrapped key, as good as the code that wraps it.
- **Live messages:** an ephemeral Nostr event signed by a key derived from the vault. Relays see that key, the time and the IP address; which shard or device it is about is encrypted.
- **Removing a device:** it stops writing and deletes everything when it hears of it or next reads the manifest. A device that is locked, off or modified doesn't: it can't be forced. So the app also suggests replacing the code (a new key for everything written from then on) and disconnecting the device in the cloud account.
- **Replacing the code:** what the removed device already had still opens with the old one. A new recovery key is made and shown at the end, and the old one stops working. The backup file of older versions (v1) opens with the old code, so the student can have it deleted (ticked in advance after a removal). That happens only after every shard in the cloud was opened with the new key. Dropbox and OneDrive keep deleted files in a bin for a while, and earlier versions of the shards in their history.
- **A removal message deletes nothing by itself.** The device stops sending and reads `manifest.json`; only a removal written there deletes. With no answer from the cloud it locks, and sends nothing until it gets one, so a forged message can at most lock a device once and hold its sync until the cloud answers.
- **A removed device can't remove others through the app,** and a removal signed by a device already known to be removed is ignored. This isn't a signature: `manifest.json` is plain, so whoever can still write to the cloud account can sign as a device that wasn't removed. That is why a lost device should also be disconnected in the cloud account.
- **Google:** leaving a computer forgets the access there, and it ends by itself within the hour. Revoking it would disconnect the student's other devices too.
- **Never synced:** staff tools' data, the admin key, cloud sign-ins, folder permissions, the demo.

## 3. Pairing a phone (QR)

- The QR link carries the chosen data in the URL fragment (`#pair=…`). Browsers never send fragments to a server, not even to GitHub Pages.
- The data is encrypted with AES-GCM-256 under a key derived from a 6-digit code shown **next to** the QR, never inside it.
- The phone removes the fragment from the address bar before anything else runs. The link expires after 2 minutes, and its one-time nonce is remembered so it cannot be imported twice.
- AI and TURN keys are off by default. The admin key can never be paired.
- **Limit:** 6 digits are few. Someone holding a photo of the QR could try every code offline. PBKDF2 slows each guess, and Moodle tokens can be revoked in Moodle (Preferences → Security keys).

## 4. Moodle

- Havruta calls Moodle's web services directly from the browser with the student's own token. Nothing passes through a Havruta server, because there is none.
- **Assignment submission is guided only.** `mod_assign_submit_for_grading` is never called without an explicit confirmation from the student.
- **Browser extension:** it opens Moodle's own mobile-login page, checks Moodle's signature (`md5(wwwroot + passport)`) and hands the token only to the Havruta tab that asked, tagged with that request's random ID. The bridge script accepts messages only from its own page and origin. It asks for permission on one Moodle site at a time, stores nothing and sends nothing anywhere else.

## 5. Feed, groups and study rooms (Nostr and WebRTC)

- **Course feed posts are public, and sealed against passers-by.** Since December 2026 a post's text, author name, topics and links are AES-GCM encrypted (`src/social/courseSeal.ts`) with a key made by HKDF from the institution and the course code, never from the room ids on the event. Relays and their search pages no longer see the text. It is **not** secrecy: course codes are few and known, so whoever tries them can read the feed. Still in the open: the author's public key, times, room ids, that a post is a past exam or a reply, reactions (a staff member's name when they verify an answer) and poll choices. Earlier posts are plain and are still read; an app that was not updated yet does not show sealed posts until it is refreshed. A student who has no course to take the key from (never the case from a course's own feed) would send as before. Relays may keep posts after they are hidden. The app asks for confirmation before the first public post.
- **Study groups are end-to-end encrypted.** The group key is a random 256-bit AES key that travels only in the invite link's fragment (`#join=…`).
- **Taking a member out** (`src/social/groupSync.ts`): only the group's creator can. The group moves to a new random key, sealed for each remaining member with NIP-44 and announced under the old key. The one taken out keeps what they already have and can still read messages written with the old key by a member whose device has not caught up yet. Not possible in a group open to its course.
- **Resending:** members keep the signed events and publish again those that fewer than two answering relays hold. The author's signature is unchanged, so a member cannot alter a message.
- **The kept whiteboard** is an encrypted addressable event per member and device, without pictures.
- **The live room's notes and chat** are kept the same way (`src/social/roomTalk.ts`): on the device under `gtalk.*` (left out of cloud backups) and as encrypted addressable events per member and device, with a 90-day expiry, at most 200 chat lines, and without the text of deleted note lines. Relays see the group id tag, the signing key and the time, not the content. What a removed member writes later counts only with the group's current key, which they can have only from a new invitation. An open room follows a key change: everyone disconnects and meets again with the new key.
- **Study rooms:** audio, video, chat and notes go peer to peer over WebRTC (DTLS-SRTP). Connection messages go through Nostr, encrypted with the group key. Without a direct connection, the board, timer, notes and chat (never sound or picture) go through the same relays as ephemeral events, encrypted with the group key; the relays see sizes and times, not content. STUN servers see the participants' IP addresses; a TURN server, if configured, relays encrypted traffic.
- **File attachments in the public feed are view links.** Anyone with the link can open the file. The app warns before the first one.
- **Group attachments are encrypted end to end** (default on). Each file gets its own random AES-GCM-256 key and IV; the ciphertext covers the original name, type and bytes, so the cloud holds only an opaque `.hvenc` blob of similar size. The key, IV and SHA-256 of the blob travel only inside the group post, which is itself encrypted with the group key; a file key is stripped from any public post. Receivers check the hash before decrypting. Inline preview is limited to PNG, JPEG and PDF detected by their first bytes; everything else (HTML and SVG included) is only offered as a download typed `application/octet-stream`. Uploading without encryption in a group asks for confirmation every time.
- **Opening them:** Dropbox lets the page read the file. Google Drive does not, so the extension (0.10.0+) can fetch it: only `https://drive.usercontent.google.com/download?id=<id>&export=download`, only for a Havruta tab, without cookies, up to 50 MB, after the student allowed that address. It passes on ciphertext; the key never reaches the extension.
- **Study room whiteboard and presenter** messages go over the same encrypted data channels. Incoming strokes are checked for shape and size and clamped to the canvas; nothing is stored after the room empties.
- **Staff badge 🎓:** shown only if the author's name appears as teaching staff in the **reader's own** Moodle participant list for that course. This stops people who are not staff from claiming the badge.
- **Key-bound staff verification:** a staff member pastes `havruta-staff-v1:<pubkey>:<course scope>:<signature>` into their Moodle profile description. The Schnorr signature (their Havruta key) covers the course scope, their Moodle user id and the key, so the line is useless in another course or another profile. Readers read it only from people their own Moodle lists as staff. Posts signed by that key get 🎓 ✓; a staff name posted with a different key gets a warning. Limits: it depends on the institution showing profile descriptions to participants, and anyone who controls the staff member's Moodle account could replace the line.
- **Courses across semesters:** public posts carry a second room id derived from the course code without the year or semester. It is as public as the per-semester id; it only makes older public posts of the same course findable.

## 6. Rendering user content (XSS)

- Markdown is parsed by Havruta's own renderer into React elements. Raw HTML is never rendered.
- Links are allowed only for `http(s)` and open with `rel="noopener noreferrer ugc"`.
- Math is rendered by KaTeX with `trust: false` and size limits, so `\href`, `\url` and similar commands do nothing.
- Formulas and code are isolated (`dir="ltr"`, `unicode-bidi: isolate`) so they read correctly inside Hebrew text.

## 7. AI (bring your own key)

- Requests go straight from the browser to the provider the student chose, with the student's key.
- Only the text the student asked to process is sent. Classmates' names are never sent.
- A monthly budget and a cost estimate are shown before use.
- The assistant lists every source it may read, and the student switches each one on or off. Own grades start off everywhere. Personal notes start off in groups and in courses the user teaches. Moodle tokens, vault keys, the staff gradebook and reserve-duty details have no path into a request.
- Of Moodle's forums only staff announcements are offered. Students' forum threads are not.
- Answers are shown as text built by the app: no raw HTML, `https:` links only, formulas without trusted commands.
- Conversations are kept on the device under `private.chats.*` keys, which are sealed in backups. Attached files are not kept.

## 8. Ads

- Ads come from a static JSON file served with the site. The choice of ad is made on the device from the course's subject.
- Nothing about the student is sent to anyone to pick an ad, and every ad is labeled "ממומן / Sponsored".

## 9. Anonymous debug log

- The "export debug log" button builds the report from an allowlist of fields: versions, browser, check results and error codes.
- A scrubber then removes anything that looks like a token, key, email, `sesskey` or user ID. Tests inject those values and check they are gone.
- Names, course titles and grades are never part of the report.

## 10. Serverless owner moderation and its threat model

Havruta has no server, so the project owner cannot delete anything from public relays or lock anyone out of the protocol. Moderation is **soft control**: it applies inside the official app only, and it never touches a user's own data.

- **Who can moderate:** only the holder of the private key matching `ADMIN_PUBKEY`. The build includes the **public** key only (repository variable `VITE_ADMIN_PUBKEY`). The private key is never in the repository, in `.env` or in CI. When the variable is empty (local development, forks), every owner feature is off.
- **The list:**
  - A Nostr event of kind 30078 with `d = havruta-global-moderation`, signed by the owner, with an optional static copy at `public/moderation.json`.
  - Every copy is verified with a full Schnorr check on a clean copy of the event, and must have `pubkey === ADMIN_PUBKEY`. Anything with a wrong signature, another key or broken JSON is dropped.
- **Anti-rollback:** the list carries `seq`, a number that only goes up. Between the relay copy, the static file and the local cache, the app keeps the verified list with the highest `seq` (on a tie, the newest `created_at`). An old list replayed by a relay cannot undo a newer one.
- **Privacy of the public list:**
  - It holds key IDs, event IDs, a fixed reason code and an optional short public note (160 characters at most).
  - The admin panel warns before signing if a note looks like an email address or a phone number.
- **Enforcement:**
  - `hide_posts` and blocked event IDs hide content in the feed. Readers can still choose "show hidden" in Settings, so nothing disappears silently.
  - `app_lock` turns off new public posts and new groups.
  - **A locked user can still open, export and back up all their own data:** grades, deadlines, drafts and backups.
- **Reports:**
  - Sealed and gift-wrapped to the owner (NIP-44 + NIP-59). Relays see only a wrapper from a throwaway key.
  - By default the seal is signed with another throwaway key too, so not even the owner learns who reported.
  - Text is capped (details 500, quote 280 characters). The same item can be reported at most once a minute.
  - A report from an encrypted group asks for confirmation, because the quoted excerpt leaves the group (to the owner only).
- **The admin key on the owner's device:**
  - It is kept in the vault as `admin-nostr-sk` and is excluded from QR pairing, cloud backups and exports.
  - The panel (`#/admin`) opens only when the key entered derives exactly `ADMIN_PUBKEY`. Its code is a separate chunk that students never download.
  - **Use a dedicated key pair for moderation, separate from your own student identity.**
- **What this cannot do:**
  - Public relays are run by others and may keep hidden posts.
  - Anyone can read the relays with another client or run a fork without the list.
  - A blocked user can create a new key. Moderation makes the official app pleasant to use; it is not access control.

## 11. Visit counting (optional)

- GoatCounter (live site only) receives fixed names of screens and actions (`src/usage.ts`), never ids, course names or grades. Off in demo mode, on the owner's devices, and for whoever turns it off in Settings.
- Cloudflare Web Analytics loads only when the build has `VITE_CF_ANALYTICS_TOKEN`. It uses no cookies and no user IDs.
- Havruta's routes live in the URL fragment, and course routes contain Moodle IDs. So the beacon runs with `spa: false` (one count per visit) and only when the visit starts on the home screen with no fragment. Visits that open on a course, an invite (`#join=`), a pairing link (`#pair=`) or the admin page (`#/admin`) are not counted at all.

## 12. Content-Security-Policy

- GitHub Pages cannot send response headers, so the build adds a `<meta http-equiv="Content-Security-Policy">` tag (`vite.config.ts`, plugin `havruta-csp`, build only).
- `script-src` allows only the site itself, a SHA-256 hash of the small inline theme script (computed at build time), Google's sign-in script (Drive) and the Cloudflare beacon (only loaded when configured). No `unsafe-eval`, no inline scripts beyond the hashed one.
- `object-src 'none'` and `base-uri 'self'` are set. `style-src` keeps `'unsafe-inline'`, because React style attributes and KaTeX need it. Style injection cannot run code.
- `connect-src` is wide (`https:` and `wss:`) on purpose. Every institution's Moodle, every relay, every cloud and every AI provider is a different host, and users can add their own. `http://localhost` is allowed for local Moodle testing.
- Limits of a meta tag: `frame-ancestors` and reporting are ignored there, so the site can be framed by others. The app holds no clickable action that is dangerous without the vault PIN.
- Checked in a browser after the change: theme, PDF import (pdf.js worker), KaTeX, relays over `wss:`, a local Moodle, staff tools, the board, notes and citations work with no violations, and a plain-`http` host is blocked. Not yet checked under the CSP: the Google, Microsoft and Dropbox sign-in popups on the live site (see the launch checklist).

## 13. Additions in v3

- **Several tabs:** locking the vault in one tab locks every open tab and clears the key from their memory (`BroadcastChannel`, with a `storage`-event fallback). Cloud sync and the outbox run under a Web Lock (a localStorage lease where Web Locks are missing), so two tabs never merge or send at once.
- **Recovery screen:** a page that crashes shows a recovery screen, not a blank page. It offers an encrypted emergency backup before anything is cleared. "Clear cache" removes only the service-worker caches, never IndexedDB. The copied error details go through the same scrubber as the debug log.
- **CSV export:** UTF-8 with a byte order mark. Any text cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading apostrophe, so a course name cannot become a spreadsheet formula (formula injection). Tests cover it.
- **Links typed by users** (planner submission links, board card links, Moodle module links) go through `safeHref` (`src/lib/safe.ts`): only `https:`, `mailto:` and in-app `#/` routes are rendered as links. `javascript:` and `data:` are dropped. Untrusted JSON (other tabs, AI streams, cloud files, the ads manifest) is parsed with `parseJson`, which never throws.
- **Staff FAQ tool:** questions go through `src/staff/pii.ts` before anything is sent to AI. It removes emails, phone numbers, 9-digit ID numbers, other long numbers, links with query strings, and the course's participant names (also with Hebrew prefixes such as ל/ב/ה, and with niqqud ignored). The tool shows exactly what will be sent and the estimated cost first.
- **Course grade snapshot (staff):** the whole-class grade report is read into memory only, summarized (median, quartiles, spread, missing count) and never saved, backed up or sent.
- **Demo mode:** uses a separate database (`HavrutaDemoDB`). Moodle calls throw, and nothing is published to relays or written to the user's cloud. Leaving demo mode deletes that database.
- **WhatsApp sharing:** a course invite carries no personal data. A study group invite carries the group key in `#join=`, so the app warns before opening WhatsApp that everyone who receives the message can read the group.
- **Grade ranges in course reviews:** off unless the student picks a range in the review form; it is never filled in from Grades. It is one of ten ranges, signed with the per-course review key, and withdrawn with the review. The chart appears from 5 reviews with a range, and never for a course with published grades (Technion, Tel Aviv). The 5 limit is about display: the review itself is public on the relays from the first one. A throwaway key for each answer was rejected, because it would let one person count as many. Nothing checks that a range is true, and one person can still make several identities.
- **Group task board and polls:** board cards travel inside group posts, so they are encrypted with the group key like any group message. Card links go through `safeHref`. Poll votes are signed Nostr events: only the latest vote per key counts, and votes after the closing time are ignored. One key is one vote, but a person can make more keys. Public polls show opinion, not an election.
- **Outbox:** items waiting to be sent are kept on the device. The outbox inspector shows only a short description, and copying an item copies the user's own text. Failed items are kept, not silently dropped, until the user deletes them.

## Open course groups

A group can be announced to its course (`src/social/openGroups.ts`). The announcement is a replaceable Nostr event (kind 30078, `d = havruta-group:<id>`). Its room tag is `SHA-256(courseHash + "|groups")` and its content (name and group key) is AES-GCM sealed with the course's key (`courseSeal.ts`). Until December 2026 that key came from the course hash, which public posts carry as a tag, so someone who collected both could open those announcements; they are still read, and a group announced then stays exposed that way until it is replaced by a new one. **Open therefore means: anyone who can work out the course's key** (institution + course code), which in practice is anyone with the course in Havruta. It is not checked against Moodle enrolment. Private groups stay invite-link only. Closing republishes the event without the key; only the creator's key can close it (others' notices are ignored), and members who already joined keep the key.

## Shared study items (`#/s/...`)

- **In the link (`#/s/u/<payload>`):** the item itself, compressed, after the `#`. Browsers do not send the part after `#` to the server, so GitHub Pages never sees it. Anyone who has the link can read the item, so the share dialog says so.
- **Through the relays (`#/s/n/<event id>~<key>`):** for items too large for a link. The encoded item is encrypted (AES-GCM, a fresh random 256-bit key per item) and posted as a kind-30078 event signed by a throwaway key, so it is not tied to the student's Nostr identity and names no course. The key exists only in the link. Relays may delete the event; the reader then sees "no longer available".
  Whoever opens such a link re-publishes the same signed event, unchanged, to configured relays that answered that they do not have it (`heal` in `share/relay.ts`). Nothing about the reader is added; the relays see the connection, as they do when the link is opened.
- **Opening:** every payload is size-capped before and while decompressing (256 KB of JSON at most), parsed in a try/catch, checked against a strict schema (version 1 only, lengths and counts capped), and rendered through the same Markdown sanitizer as the rest of the app. An event from the relays must have exactly the requested id, a valid signature and decrypt with the link's key.
- **Saving:** "Save to my Havruta" keeps only the encoded payload in `localStorage` for at most a day, until setup or unlock. Saved cards start with a fresh review history; the sender's history is never shared.

## Submitted files on the grading screen
- A submission is fetched as bytes and drawn by Havruta (`src/staff/submissionLoader.ts`, `SubmissionViewer.tsx`). Moodle is never framed.
- Order: the browser, then the extension (0.7.0+, only `/webservice/pluginfile.php/` on a site the user allowed, no cookies, nothing stored), then the user's own proxy if set.
- Files stay in memory only: up to six, cleared when leaving the course's grading screen. Requests use `no-store`, so the browser's disk cache does not keep them either.
- Submitted HTML is shown as source text; SVG only inside `<img>`; notebooks never render HTML output; downloads use a neutral type so a submitted page cannot open as part of this site.
- ZIP files are listed from their index without unpacking, with limits on the number of files, total size and ratio.

## Deadlines from university systems (extension 0.8.0+)
- The sites that may be read are a fixed list in `extension/portals.js`. The app and `selectors.json` cannot add to it, and each site also needs the browser's own permission, asked on the extension's approval page.
- `selectors.json` is refreshed daily from this site and used only if it passes a strict check (known systems and fields, short strings, date patterns without repeated groups). A date counts as a deadline only next to a word such as "due" or under such a table heading. It is data: there is no `eval` and no remote code. Otherwise the copy inside the extension is used.
- Pages are fetched with the student's existing login. Passwords are never read. A redirect to another site ends the read. The page is parsed without running scripts, and only title, date and link leave the content script. User, session and key parameters are removed from links.
- The addresses of the pages stay on this device (`campus.portals`) and are not backed up. The tasks themselves are backed up like any planner item.

## Session mode (extension 0.9.0+)
- For Moodle sites that give no app key. The extension reads the site with the browser's own login. Passwords and cookies are never read or stored: requests use `credentials: "include"` and the browser adds its cookies.
- Only the Havruta tab may ask, only for a site the student approved, and only for the pages, files and read-only functions listed in `extension/session.js`. Moodle's page key (`sesskey`) stays in the extension.
- Pages are parsed with `DOMParser`; nothing in them runs, and all text shown goes through the usual rendering.
- What the extension keeps per site: its address, the path of the login button, the keep-alive choice and whether a login is needed. Disconnecting removes it, and the site's permission too.
- Renewal opens at most one background tab for up to 10 seconds, with a pause between tries. The login is brought to the front only after the student's own click.

## Renewing an ended Moodle key (extension 0.11.0+)

Moodle ends every app key after a time each university sets (`tokenduration`, 12 weeks by default). A key can't be extended, and before it ends Moodle hands out the same one again. So when Moodle refuses the key, the page (`src/moodle/renew.ts`) asks the extension for the next one:

- Only a site the student already approved. The extension uses the login in the browser; it never sees or keeps a password.
- If the login ended too, one background tab opens for up to 10 seconds. By itself this is tried at most every 6 hours after a refusal. A login is never brought to the front.
- The link must carry the one-time signature of this request, and the new key is kept only if Moodle says it belongs to the same user number.
- The background check renews its key the same way, without opening any tab.
- A phone has no extension: there the student logs in again.

## Notifications while Havruta is closed (extension 0.10.0+)

Three separate switches, all off by default, in Settings → Reminders. Turning one on opens the extension's own page, which explains it and asks. Only Havruta pages may hand anything over, and a click opens only the Havruta address that did.

- **Reminders.** At most 200 entries: task name, course, time and an in-app `#/` route, in `chrome.storage.local`, each until its time. Turning off erases them.
- **New grades and assignments** (`extension/watch.js`). Every half hour while the browser is open, not at night, the extension asks the student's Moodle for the grades and assignments of up to 15 current courses. The Moodle key is held in `chrome.storage.session` (memory, gone when the browser closes) and never written to disk; Havruta hands it over again when it is unlocked. Kept on disk: item numbers and the time of a grade, to know what is new, never the grade. The notice names the course only.
- **The student's phone** (`extension/webpush.js`, `src/reminders/phonePush.ts`). The phone's browser makes a push address with a key pair of its own. The phone leaves both on the public relays for ten minutes, encrypted with a key derived (PBKDF2, 250,000 rounds) from a 12-character code (60 random bits) shown on its screen; the student types the code on the computer. After that the computer's extension sends straight to the push service of the phone's browser (Google, Apple, Mozilla or Microsoft), encrypted by the Web Push standard (RFC 8291). That service sees an address, a time and a size, not the text. Havruta has no server in the path. The extension keeps the address in `chrome.storage.local`, sends only to those four services, and asks permission for the one it needs. Connecting again replaces the previous computer.
- **Google Calendar.** Events carry their own reminders. A personal extension's date is used, its reason is not sent.
- **Android.** An installed Havruta may be woken by Chrome now and then; the coming reminders wait in this device's cache.

## Files and copies in the student's cloud

- Files the student added are copied only if they turn it on, up to 25 MB each and 500 MB in all. They are not encrypted by Havruta: they sit in the student's own account as ordinary files.
- A Moodle that only the extension reads: its deadlines and announcements travel in the sealed part of the backup, so a phone with the same vault shows them.
