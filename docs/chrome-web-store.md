# Publishing the extension to the Chrome Web Store

**Live:** https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo (version 0.9.0; 0.12.1 is in review).

**Uploading an update:** developer dashboard → the item → Package → Upload new package → `havruta-extension.zip`, update the permission justifications and data usage below, submit. No extra fee. Users get it automatically once approved; then raise `STORE_VERSIONS.chrome` in `src/moodle/extensionLinks.ts`.

Publishing turns installation into one click on **Add to Chrome**: no zip file and no Developer mode. Microsoft Edge can install from the Chrome Web Store too.

1. Register at https://chrome.google.com/webstore/devconsole. This costs a one-time $5 fee.
2. **New item** → upload `havruta-extension.zip` (download it from https://havruta-app.github.io/havruta-extension.zip). `npm run ext:zip` builds it from `extension/` without the localhost permissions used only for development.
3. Fill in the listing:
   - **Name:** Havruta – Moodle connector (חברותא – מחבר Moodle)
   - **Short description:** Gets your Moodle token after you log in (SSO included) and hands it only to Havruta.
   - **Category:** Education
   - **Single purpose:** Connect a student's own Moodle account to the Havruta study app.
   - **Permissions justification:**
     - `webRequest`: read Moodle's `moodlemobile://token=` redirect on the user's own Moodle site.
     - `storage`: keep the login request while the user signs in.
     - `scripting`: read the "launch the app" link when Moodle shows a page instead of a redirect.
     - `alarms`: only for a Moodle site that gives no app key (mobile access is off or too old) and that the student connected through this browser's login. About every 20 minutes the extension tells that site the student is still there, as an open Moodle tab does, so the login doesn't end in the middle of the day. If it did end, it may open the site's own login page in one background tab for up to 10 seconds, and close it; it is shown only when the student pressed sync. The student can turn this off in Havruta's settings, and disconnecting the site removes it.
     - Optional host permission: requested per Moodle site, only after the user clicks Allow. Used to read the login redirect and, for teaching staff, to fetch a submitted file they open on the grading screen (since 0.7.0), and to read the deadlines page of a university system the student connects (since 0.8.0; the sites are a fixed list in `portals.js`).
   - **Privacy policy URL:** https://havruta-app.github.io/privacy.html
   - **Data usage:** tick "Personally identifiable information" (since 0.9.0: the student's name on their own Moodle), "Authentication information" and "Website content". Collects "Authentication information" (the Moodle token), which is passed only to the user's own Havruta tab and never sold or transferred. Since 0.7.0 also "Website content": a submitted file the grader opens, passed only to their own Havruta tab and never stored. Since 0.9.0, for a site connected through the browser's login, also the student's own course pages, deadlines, messages and grades on that site, passed only to their own Havruta tab and never stored by the extension. Since 0.8.0 also the title, date and link of tasks on a page the student chose, passed only to their own Havruta tab.
   - **Graphics** (in `docs/store-assets/`): three 1280×800 screenshots and the 440×280 small promo tile. The store icon is `extension/icon128.png`.
4. Submit for review. The first review usually takes a few days.
5. The store address is in `src/moodle/extensionLinks.ts`, used by every install button.

## Note to the reviewer (0.9.0)

> Some universities run a Moodle that gives no key to apps. For those sites only, and only after the student presses Connect and approves that one site, the extension reads the student's own Moodle pages with the login already in the browser. It never sees or stores a password or a cookie: requests go out with the browser's own cookie jar, only to the approved Moodle address, and only to a fixed list of read-only pages and functions in `session.js`. `alarms` keeps that login from ending during the day, and a background tab of the same Moodle site may open for a few seconds to renew it. No permission is requested for any third party or for the university's identity provider, and no code is loaded from outside the package.

## Version 0.12.1 (submitted 25.12.2026, in place of 0.12.0)

0.12.1 fixes one case: Haifa's Moodle shows its error page also to a student who is not logged in. 0.12.0 gave up there; 0.12.1 opens the university's login. No new permissions, same texts. With 0.12.0 the site asks the student to log in to Moodle first, and goes on by itself.

## Version 0.12.0 (replaced by 0.12.1 before approval; includes 0.10.0 and 0.11.0)

0.12.0 adds: some Moodle sites hand over the key only right after a fresh login and show an error to a student who is already logged in. The extension then renews the login by itself, in the tab the student just opened: once through the site's own university login, and if needed through Moodle's own logout link and a new login. No new permission.

0.11.0 adds: when the university's Moodle ends the student's key (usually after 12 weeks), the extension takes the next one from the same, already approved site, with the login the browser already has. If that login ended too, one background tab may open for up to 10 seconds so the university can renew it. No new permission.

New, all off until the student turns it on: reminders for deadlines while Havruta is closed, a background check for new grades and assignments, encrypted notifications to the student's own phone, a popup with the coming deadlines, and one-click opening of encrypted study group files from Google Drive.
- **Justification for `notifications` (optional permission):** "Shown only after the student turns them on in Havruta and approves. The extension then displays reminders for the student's own deadlines, and a notice when a new grade or assignment appears in their Moodle, while the browser is open."
- **Justification for the push hosts (optional host permissions: `fcm.googleapis.com`, `web.push.apple.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`):** "Requested one at a time, only when the student connects their own phone. The extension sends the student's own notifications, end-to-end encrypted by the Web Push standard, to the push service of their phone's browser. No server of ours is involved."
- **Justification for `drive.usercontent.google.com` (optional host permission):** "Requested only when a student opens an encrypted file that a study group member shared through Google Drive, which does not let web pages read files. The extension downloads that one file, without cookies or the Google login, and hands the still-encrypted bytes to the Havruta tab that asked."
- **Data usage:** the names, courses and dates of the student's assignments are kept on the device until the reminder is shown. The Moodle key for the background check is held in memory only and sent only to the student's own Moodle. A notification to the phone carries a course or assignment name, never a grade, encrypted.
- Until it is approved, the option does not appear to people with an older version.
