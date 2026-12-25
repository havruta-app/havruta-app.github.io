# Manual launch checklist · רשימת פעולות ידניות להשקה

Things only the project owner can do, outside the code. Everything here is a one-time step in a website or on your own computer. Nothing here needs a server.

> "Verified" below means someone actually ran it. Items marked ⬜ have **not** been tested live.

## 1. Owner moderation (admin key)

1. **Create a dedicated key pair for moderation**, separate from your own Havruta student identity. On your computer, inside the project folder:
   ```bash
   node --input-type=module -e "import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'; const sk = generateSecretKey(); console.log(nip19.npubEncode(getPublicKey(sk))); console.log(nip19.nsecEncode(sk));"
   ```
   The first line (`npub1…`) is public. The second (`nsec1…`) is the private key.
2. **Save the `nsec1…` in a password manager only.** Never put it in the repository, in `.env`, in GitHub Actions, or in a chat.
3. **GitHub → the repository → Settings → Secrets and variables → Actions → Variables → New repository variable:**
   - Name: `VITE_ADMIN_PUBKEY`
   - Value: the `npub1…` line.

   It is a *variable*, not a secret: a public key is public by nature.
4. Push any commit, or run the "Deploy" workflow, so the site is rebuilt with the key.
5. Open `https://havruta-app.github.io/#/admin`, paste the `nsec1…` and check the panel opens. ⬜
6. **Optional, recommended:** in the panel, Publish → "Download signed moderation.json", put the file in `public/moderation.json` and commit it. That gives a static copy of the list that works even if relays forget it.

## 2. Visit counting (optional)

1. Cloudflare dashboard (free account) → **Web Analytics** → Add a site → `havruta-app.github.io` → choose the **JS snippet** option.
2. Copy only the `token` value from the snippet (32 letters and digits).
3. Add the repository variable `VITE_CF_ANALYTICS_TOKEN` with that value and redeploy. ⬜

If you skip this, no analytics script is loaded at all.

## 3. Cloud connections

| Service | Status | What is left |
|---|---|---|
| Google Drive (`GOOGLE_CLIENT_ID`) | ✅ verified by the owner | Origin `https://havruta-app.github.io` already added |
| Dropbox (`DROPBOX_APP_KEY`) | ✅ verified by the owner | Make sure **`sharing.write`** is ticked under Permissions (needed for file attachments). Users who connected before it was added get a reconnect button. ⬜ |
| OneDrive + Outlook mail (`MSAL_CLIENT_ID`) | ✅ registered (personal Microsoft account) | Single-page application, redirect `https://havruta-app.github.io/`, Graph permissions `Files.ReadWrite.AppFolder`, `Mail.ReadWrite`, `Mail.Send`, `User.Read`. University Microsoft 365 accounts need their IT to approve the app (admin consent). |

## 4. Institutions

| Institution | Status |
|---|---|
| Technion 2024–2026 | ✅ verified by the owner (connect without extension, roles, deadlines) |
| Haifa 2026 (mw26) | ✅ verified by the owner (sign out and in again, then copy the link) |
| Haifa 2025 (mw25) | ❌ older Moodle, does not return the app link after login |
| Tel Aviv, Hebrew U, Ben-Gurion | ⬜ address checked from public pages; ask a student there to try connecting once |
| Bar-Ilan, Open U, Ariel, Reichman, abroad | ⬜ address not verified (marked "not verified" in the app) |

When a friend tries, ask them to press **Settings → Moodle check → Copy report** and send you the text. It contains no names, tokens or grades.

## 5. Browser extension stores

The extension is optional (connecting without it works on desktop, and phones pair by QR).

1. **Chrome Web Store**: ✅ live, version 0.9.0: https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo
   - ⬜ Upload the newer `havruta-extension.zip` as an update (Package → Upload new package) with the permission and data-use answers from `docs/chrome-web-store.md`. After approval raise `STORE_VERSION` in `src/moodle/extensionLinks.ts`.
2. **Edge Add-ons**: in review. ⏳ Until then Edge installs from the Chrome Web Store.
3. **Firefox Add-ons**: not submitted yet. The zip is built and passes Mozilla's linter.

When Edge or Firefox approves it, put the address in `EDGE_ADDONS_URL` / `FIREFOX_ADDONS_URL` (same file) and the button appears.

## 6. Google Calendar sync scope

For "sync to Google Calendar" (timetable and exams): Google Cloud Console → APIs & Services → enable **Google Calendar API**; OAuth consent screen → Data access → add the scope `https://www.googleapis.com/auth/calendar.app.created`. Without it, the calendar button explains the missing permission and nothing else is affected. ✅ done; tested with a real account (Dec 2026): the Havruta calendar appeared with the classes.

To try Google on the test site (havruta-dev.pages.dev) too: in Cloudflare Pages add the build variable `VITE_GOOGLE_CLIENT_ID` (the same public client ID), and in Google Cloud Console → Credentials add `https://havruta-dev.pages.dev` to the client's authorised JavaScript origins. Without this the test site shows a calm "not set up on this copy" note.

## 7. Live checks not done yet

- ⬜ A study room between two real devices on university Wi-Fi. If they cannot connect, set up a TURN server (Settings → Study rooms → TURN; free options are listed there) and press "Test TURN server".
- ⬜ The live calendar subscription on a real phone calendar (Google / Apple).
- ⬜ Publishing a moderation list and a report through real relays. The development sandbox cannot reach public relays.
- ⬜ File attachments from Google Drive and Dropbox at the new address.
- ⬜ Installing the app to the Home Screen on an iPhone and getting a notification.
- ⬜ Connecting a real phone to the extension (Settings → Reminders) and getting the test notification with Havruta closed: once on Android, once on iPhone.
- ⬜ "Connect with Google" (one consent for Drive and Calendar) on a computer, then "Fast restore from Google Drive" on a phone.
- ⬜ The in-app QR scanner on a real Android phone (iPhones use the camera app, which opens the link).
- ⬜ A Google Calendar reminder ringing on a real phone after a sync.
- ⬜ The staff key line in a real Technion Moodle profile: a staff post should show 🎓 ✓.
- ⬜ Staff tools → course snapshot on a real course with a TA account (the whole-class grade report needs grading rights).
- ⬜ Google, Microsoft and Dropbox sign-in popups on the live site, now that the page has a Content-Security-Policy. If a popup is blank or a console error says "Refused to … Content Security Policy", copy that line to me.
- ⬜ The "update ready" banner: after the next deploy, an open tab should offer "Refresh" instead of reloading by itself.

## 8. Before announcing on social media

1. Open the site in a private window: the landing page, **"Try it without connecting"** (demo mode), then leave the demo. 2 minutes.
2. Check the footer links: About, Privacy, Terms.
3. Share the site link in WhatsApp to yourself and check the preview image and title appear (Open Graph).
4. Optional: ask one friend at the Technion to connect and send the anonymous Moodle check report.
