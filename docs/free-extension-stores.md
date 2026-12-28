# התוסף בחנויות: Chrome, Edge ו-Firefox

| חנות | מצב | קישור |
|---|---|---|
| Chrome Web Store | 0.12.1 באוויר (אושרה 26.12.2026) | https://chromewebstore.google.com/detail/edfgefcgefdhhhpdjkkhpiklbkmcogjo |
| Edge Add-ons | 0.12.1 באוויר (אושרה 25.12.2026) | https://microsoftedge.microsoft.com/addons/detail/iaeccconmecafdjdhommklnacieoopig |
| Firefox Add-ons | 0.12.1 באוויר (אושרה 28.12.2026) | https://addons.mozilla.org/addon/havruta-moodle-connector/ |

כל הקישורים נמצאים בקובץ אחד: `src/moodle/extensionLinks.ts`. כשעדכון גרסה מאושר, מעלים שם את הגרסה של אותה חנות ב-`STORE_VERSIONS`.

שתי חבילות, שתיהן נבנות ב-`npm run build` (סקריפט `tools/pack-extension.mjs`, מאותו קוד בדיוק). הגרסה נמצאת ב-`extension/manifest.json`:
- **Chrome / Edge / Brave:** https://havruta-app.github.io/havruta-extension.zip (`background.service_worker`, בלי הגדרות Firefox).
- **Firefox:** https://havruta-app.github.io/havruta-extension-firefox.zip (`background.scripts` ו-`browser_specific_settings.gecko`).

אין בהן הרשאות localhost. את גרסת Firefox כדאי לבדוק עם `npx web-ext lint -s <תיקייה מחולצת>` לפני ההגשה.

התוסף לא חובה: אפשר להתחבר גם בלי תוסף (העתקת קישור) ולחבר טלפון ב-QR. התוסף רק חוסך את ההעתקה.

## טקסטים משותפים (להעתקה)

- **שם:** Havruta – Moodle connector (חברותא – מחבר Moodle)
- **תיאור קצר:** Connects your own Moodle account to the Havruta study app after you sign in (university SSO included). The key goes only to your Havruta tab.
- **תיאור מלא:**
  Havruta is a free study app for Moodle students, with no server of its own. This extension connects your own Moodle account to it. You sign in to your university's Moodle in the usual way, and the extension hands the connection to the Havruta tab that asked for it.

  • Most sites: it catches the key Moodle gives its official mobile app.
  • Sites that give no such key: it reads your own courses, materials, due dates, messages and grades with the login already in your browser. Read only.
  • It can open course files that Moodle doesn't let other pages show, and read due dates from other university systems you choose to connect.

  Your password is never read. Everything goes only to your own Havruta tab, and access to each site is requested only after you click "Allow". Open source: https://github.com/havruta-app/havruta-app.github.io
- **קטגוריה:** Education
- **מדיניות פרטיות:** https://havruta-app.github.io/privacy.html
- **אתר:** https://havruta-app.github.io
- **הסבר להרשאות:**
  - `webRequest`: reads Moodle's `moodlemobile://token=` redirect on the user's own Moodle site.
  - `scripting`: reads the "launch the app" link when Moodle shows a page instead of a redirect.
  - `storage`: keeps the pending sign-in request while the user signs in.
  - `alarms`: only for a Moodle site that gives no app key and that the student chose to connect through the browser's own login. Every 20 minutes or so it tells that site the student is still there, so the login doesn't end mid-day. If it did end, the site's own login page may open in a background tab for up to 10 seconds. Never a third-party or identity-provider permission. Can be turned off in Havruta's settings.
  - Optional host permission (`https://*/*`): requested per Moodle site, only after the user clicks Allow.
- **תמונות:** בתיקייה `docs/store-assets/`: שלושה צילומי מסך 1280×800, תמונת קידום 440×280. האייקון: `extension/icon128.png`.

## Microsoft Edge Add-ons (חינם)

1. נכנסים ל-https://partner.microsoft.com/dashboard/microsoftedge/public/login?ref=dd עם **חשבון Microsoft פרטי** (Outlook/Hotmail, לא חשבון האוניברסיטה).
2. נרשמים כמפתח: **Account type: Individual**, ממלאים שם ומייל. אין תשלום.
3. **Create new extension** ← מעלים את `havruta-extension.zip` (החבילה של Chrome/Edge).
4. **Availability:** Public, כל השווקים.
5. **Properties:** Category: Education, Privacy policy: הקישור למעלה, Website: הקישור למעלה.
6. **Store listings** ← שפה English (ואם רוצים גם Hebrew): התיאורים מלמעלה, האייקון וצילומי המסך.
7. **Submit**. הבדיקה לוקחת בדרך כלל עד 7 ימי עבודה. בשדה "Notes for certification" מדביקים את הסבר ההרשאות.

**עדכון גרסה בזמן שהגשה עוד בבדיקה:** Extension overview ← Cancel submission, מחליפים את החבילה ב-Packages, ומגישים מחדש. הבדיקה מתחילה מההתחלה. אין חובה: Edge מתקין ומעדכן גם מהחנות של Chrome.

## Firefox Add-ons (חינם, כולל Firefox לאנדרואיד)

1. נכנסים ל-https://addons.mozilla.org/developers/ עם חשבון Mozilla (נפתח בחינם עם מייל).
2. **Submit a New Add-on** ← **On this site** ← מעלים את `havruta-extension-firefox.zip`.
3. סימון **Firefox for Android** בנוסף ל-Firefox: התוסף מוגדר גם לאנדרואיד (`gecko_android`), כך שסטודנטים עם Firefox בטלפון יוכלו להתקין אותו.
   (בפועל הגשנו רק ל-Firefox במחשב, עד שננסה בטלפון אמיתי.)
4. "Do you need to submit source code?": **No** (הקוד לא מכווץ ולא עבר build).
5. ממלאים את התיאורים, הקטגוריה (Education / Other) ומדיניות הפרטיות.
6. בהערות לבודק מדביקים את הסבר ההרשאות. הבדיקה לוקחת בדרך כלל מכמה שעות עד כמה ימים.

**עדכון גרסה:** ב-My Add-ons ← Havruta ← **Upload New Version** ← `havruta-extension-firefox.zip`. לא Submit a New Add-on.

**הצהרת מידע (Firefox בלבד):** ב-`manifest.json` כתוב `required: none`, ו-`optional: websiteContent` להתראות לטלפון. Firefox מבקש את ההסכמה רק כשהסטודנט מחבר טלפון.

## אחרי אישור של עדכון

שלוש החנויות באוויר, והכתובות כבר ב-`src/moodle/extensionLinks.ts`. אחרי כל עדכון שאושר מעלים את הגרסה של אותה חנות ב-`STORE_VERSIONS`.

## התקנה ידנית בלי חנות (Load unpacked)

למפתחים ולרשתות שחוסמות את החנות. באתר היא מקופלת מתחת לכפתור החנות ("התקנה ידנית / מפתחים"): שלושה צעדים עם ציורים, כפתור הורדה, כפתור העתקה של כתובת עמוד התוספים (`chrome://extensions`, `edge://extensions`, `brave://extensions`), ובדיקה חיה שמזהה לבד שהתוסף הותקן. אם מותקן גם העותק מהחנות, מסירים אותו קודם.
מ-0.6.0 התוסף נכנס מיד גם ללשוניות חברותא שכבר פתוחות (בלי לרענן את הדף).
ב-Firefox: `about:debugging#/runtime/this-firefox` ← "Load Temporary Add-on" ← בוחרים את ה-zip. ההתקנה זמנית, עד סגירת הדפדפן. להתקנה קבועה מתקינים מהחנות.

## מה התוסף יודע לטפל בו (0.6.0)
- הפניה של Moodle ל-`<scheme>://token=…` (גם scheme שהמוסד כופה).
- דף עם קישור במקום הפניה (אחרי SSO שדורש אישור, או ב-iOS).
- התחברות שמסתיימת בלשונית אחרת: הטוקן מזוהה לפי ה-passport החד-פעמי.
- הבדלים בכתובת (`http`/`https`, `www.`, אותיות גדולות, `/` בסוף). האפליקציה שומרת אחר כך את הכתובת הרשמית של Moodle.
- Firefox לאנדרואיד: מוגדר, אבל עוד לא נבדק בטלפון אמיתי.
