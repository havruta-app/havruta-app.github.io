---
name: havruta-social-qa
description: End-to-end checks of Havruta's social layer with several users at once - course feed on Nostr, verified staff badge, encrypted study groups, open course groups, WebRTC study rooms, and share links opened in incognito/WhatsApp. Use after changing anything in src/social, src/share, groups, rooms or the feed, or when asked to test them.
---

# Havruta social QA

Demo mode talks to no relay, so social tests use real (throwaway) accounts in separate browser contexts, all pointed at a local relay. Public `wss://` relays are blocked in the tests, so nothing reaches real users.

## Setup
1. App: `npx vite --port 5173` (background).
2. Local relay: `bash .claude/skills/havruta-social-qa/start-relay.sh` → `ws://localhost:7777` (stores events, forwards ephemeral ones such as room signalling).
3. In a script: `import { openBrowser, newUser, setRelay, relayEvents } from "./.claude/skills/havruta-social-qa/users.mjs"`.
   `newUser(browser)` = new context + account with a throwaway PIN + relay set + public wss blocked. `newUser(browser, { incognito: true })` = a guest with no account (for share links). Fake mic/camera are on.

## What to check (one window per user)
- **Feed**: A posts in a course feed → B (same course) sees it within seconds; C (other course) does not. Reactions count once per user. Deleting/hiding works. The public-post warning shows before the first post.
- **Staff badge 🎓 ✓**: only for a key bound to a staff profile; a student setting a staff-looking name gets no ✓ ("unverified").
- **Encrypted group**: A creates a group and invites B by link/QR; B joins and reads; C with the group id but no key sees nothing. Group messages never appear in the course feed (check the relay: content is ciphertext, no plain text).
- **Open course group**: visible to everyone in the course; join without an invite.
- **Room (WebRTC)**: A and B join; both see each other; mute/unmute, "mute everyone for me", per-person mute, video on/off, screen share, whiteboard. Leaving cleans up. Note: in one container both peers are local, so this does not prove NAT traversal.
- **Share link** (cheat sheet, flashcards, quiz): create in A → open in `newUser(b, { incognito: true })` → opens with no PIN and no Moodle, shows content, "save" leads to sign-up and then imports. Also at width 360 and with a WhatsApp in-app user agent. Large items go through the relay; small ones live in the link itself.
- **Privacy**: no grades, tokens or emails in any event sent to the relay (`relayEvents()` counts them; read `~/.cache/havruta-relay/relay.log` or add a REQ to inspect).
- Errors: every user's `errors` array must stay empty.

## Report honestly
Local relay + local peers ≠ the real world. Always list what still needs a real test: public relays (rate limits, bans), two real devices on different networks (TURN), iPhone Safari and WhatsApp's browser, real Moodle courses for course-scoped feeds.
