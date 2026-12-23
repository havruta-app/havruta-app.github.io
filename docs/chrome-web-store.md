# Publishing the extension to the Chrome Web Store

**Live:** https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo (version 0.6.0).

**Uploading an update:** developer dashboard → the item → Package → Upload new package → `havruta-extension.zip`, update the permission justifications and data usage below, submit. No extra fee. Users get it automatically once approved; then raise `STORE_VERSION` in `src/moodle/extensionLinks.ts`.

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
     - Optional host permission: requested per Moodle site, only after the user clicks Allow. Used to read the login redirect and, for teaching staff, to fetch a submitted file they open on the grading screen (since 0.7.0), and to read the deadlines page of a university system the student connects (since 0.8.0; the sites are a fixed list in `portals.js`).
   - **Privacy policy URL:** https://havruta-app.github.io/privacy.html
   - **Data usage:** collects "Authentication information" (the Moodle token), which is passed only to the user's own Havruta tab and never sold or transferred. Since 0.7.0 also "Website content": a submitted file the grader opens, passed only to their own Havruta tab and never stored. Since 0.8.0 also the title, date and link of tasks on a page the student chose, passed only to their own Havruta tab.
   - **Graphics** (in `docs/store-assets/`): three 1280×800 screenshots and the 440×280 small promo tile. The store icon is `extension/icon128.png`.
4. Submit for review. The first review usually takes a few days.
5. The store address is in `src/moodle/extensionLinks.ts`, used by every install button.
