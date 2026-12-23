/** Moodle pages as the common themes draw them (written by hand for these tests, no real site, no real people). */
export const SITE = "https://moodle.college.test";
const head = (key: string, id: number, extra = "") => `<!DOCTYPE html><html dir="rtl" lang="he"><head><script>var M = {}; M.cfg = {"wwwroot":"https:\\/\\/moodle.college.test","sesskey":"${key}"${extra}};</script></head><body id="page-my-index"><div class="usermenu"><span class="usertext mr-1">נועה לוי</span><a href="${SITE}/user/profile.php?id=${id}">פרופיל</a><a href="${SITE}/login/logout.php?sesskey=${key}">יציאה</a></div>`;
export const home = (key = "Abc123", id = 42) => `${head(key, id)}
<div class="card" data-course-id="7"><a href="${SITE}/course/view.php?id=7" class="aalink coursename"><span class="sr-only">שם הקורס</span> מבוא לכלכלה 2025</a></div>
<ul><li><a title="STAT-11" href="/course/view.php?id=11">סטטיסטיקה א'</a></li><li><a href="/course/view.php?id=1">דף הבית</a></li></ul></body></html>`;
export const loginPage = (links = "") => `<!DOCTYPE html><html><body id="page-login-index"><form action="${SITE}/login/index.php"><input type="hidden" name="logintoken" value="tok123"><input type="password" name="password"></form>${links}</body></html>`;

/** Moodle 4.x, Boost. */
export const course4 = `${head("Abc123", 42)}<ul class="topics">
<li id="section-0" class="section course-section main" data-id="100" data-number="0" data-for="section"><h3 class="sectionname"><a href="#">כללי</a></h3>
 <div class="summarytext"><p>ברוכים הבאים <img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">קישור</a></p></div>
 <ul class="section"><li class="activity forum modtype_forum" id="module-501" data-for="cmitem" data-id="501"><div class="activity-item" data-activityname="לוח הודעות"><img class="activityicon" src="${SITE}/theme/image.php/boost/forum/1/monologo"><div class="activityname"><a href="${SITE}/mod/forum/view.php?id=501" class="aalink stretched-link"><span class="instancename">לוח הודעות <span class="accesshide"> פורום</span></span></a></div></div></li></ul></li>
<li id="section-1" class="section course-section main" data-id="101" data-number="1" data-for="section"><h3 class="sectionname">שבוע 1</h3>
 <ul class="section">
 <li class="activity resource modtype_resource" id="module-502" data-for="cmitem" data-id="502"><div class="activity-item"><img class="activityicon" src="${SITE}/theme/image.php/boost/core/1/f/pdf?filtericon=1"><a class="aalink" href="${SITE}/mod/resource/view.php?id=502"><span class="instancename">הרצאה 1<span class="accesshide"> קובץ</span></span></a></div></li>
 <li class="activity folder modtype_folder" id="module-503" data-for="cmitem" data-id="503"><a class="aalink" href="${SITE}/mod/folder/view.php?id=503"><span class="instancename">תרגילים</span></a></li>
 <li class="activity assign modtype_assign hiddenactivity" id="module-504" data-for="cmitem" data-id="504"><a class="aalink" href="${SITE}/mod/assign/view.php?id=504"><span class="instancename">מטלה 1</span></a><div class="availabilityinfo">זמין מ-3 בנובמבר</div></li>
 <li class="activity lti modtype_lti" id="module-505" data-for="cmitem" data-id="505"><a class="aalink" href="${SITE}/mod/lti/view.php?id=505"><span class="instancename">הקלטות Panopto</span></a></li>
 </ul></li></ul>
<section class="block_panopto block card" data-block="panopto" data-instance-id="9"><h5 class="card-title">Panopto</h5><div class="card-text content"><a href="https://college.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=1">הרצאה מוקלטת</a></div></section></body></html>`;

/** Moodle 3.x, Classic. */
export const course3 = `${head("Abc123", 42)}<ul class="weeks">
<li id="section-0" class="section main clearfix" role="region" aria-label="General"><div class="content"><h3 class="sectionname"><span>General</span></h3><div class="summary"></div>
<ul class="section img-text"><li class="activity url modtype_url" id="module-31"><div><div class="mod-indent-outer"><div class="activityinstance"><a class="" onclick="window.open('x')" href="${SITE}/mod/url/view.php?id=31"><img src="${SITE}/theme/image.php/classic/url/1/icon" class="iconlarge activityicon"><span class="instancename">Zoom room<span class="accesshide"> URL</span></span></a></div><div class="contentafterlink"><p>Every Sunday</p></div></div></div></li>
<li class="activity label modtype_label" id="module-32"><div class="contentwithoutlink"><p>Read before class</p></div></li></ul></div></li>
<li id="section-1" class="section main clearfix" role="region" aria-label="Week 1"><div class="content"><h3 class="sectionname"><span>Week 1</span></h3><ul class="section img-text"><li class="activity resource modtype_resource" id="module-33"><a href="${SITE}/mod/resource/view.php?id=33"><img src="${SITE}/theme/image.php/classic/core/1/f/powerpoint-24" class="iconlarge activityicon"><span class="instancename">Slides 1<span class="accesshide"> File</span></span></a></li></ul></div></li></ul></body></html>`;

export const folder = `${head("Abc123", 42)}<div class="foldertree"><ul><li><ul>
<li><span class="fp-filename-icon"><a href="${SITE}/pluginfile.php/900/mod_folder/content/0/%D7%AA%D7%A8%D7%92%D7%99%D7%9C%201.pdf?forcedownload=1"><span class="fp-filename">תרגיל 1.pdf</span></a></span></li>
<li><span class="fp-filename">פתרונות</span><ul><li><a href="${SITE}/pluginfile.php/900/mod_folder/content/0/sol/one.docx?forcedownload=1"><span class="fp-filename">one.docx</span></a></li></ul></li></ul></li></ul></div></body></html>`;

/** The student's grade report. No weight or percentage column, Hebrew names, a hidden trap in the feedback. */
export const grades = `${head("Abc123", 42)}<table class="generaltable user-grade"><thead><tr><th class="header column-itemname" colspan="2">פריט</th><th class="header column-grade">ציון</th><th class="header column-range">טווח</th><th class="header column-feedback">משוב</th></tr></thead><tbody>
<tr><th class="level1 levelodd oddd1 b1b b1t column-itemname" colspan="5" id="cat_70_42">מבוא לכלכלה</th></tr>
<tr><th class="level2 leveleven item b1b column-itemname" id="row_71_42"><a class="gradeitemheader" href="${SITE}/mod/assign/view.php?id=504">מטלה 1</a></th><td class="level2 item column-grade" headers="cat_70_42 row_71_42 grade">92.50</td><td class="level2 item column-range">0&ndash;100</td><td class="level2 item column-feedback"><div class="text_to_html">יפה מאוד<img src=x onerror=alert(1)></div></td></tr>
<tr><th class="level2 leveleven item b1b column-itemname" id="row_72_42"><span class="gradeitemheader">בוחן אמצע</span></th><td class="level2 item column-grade">-</td><td class="level2 item column-range">0&ndash;20</td><td class="level2 item column-feedback">&nbsp;</td></tr>
<tr><th class="level1 levelodd oddd1 baggb b2t column-itemname" id="row_70_42"><span class="gradeitemheader">סה"כ בקורס</span></th><td class="level1 baggb column-grade">92.50 (א)</td><td class="column-range">0&ndash;100</td><td class="column-feedback">&nbsp;</td></tr>
</tbody></table></body></html>`;
export const grades4 = `<table class="table user-grade"><tbody><tr><th class="level2 item column-itemname" id="row_81_42"><a class="gradeitemheader" href="${SITE}/mod/quiz/view.php?id=61">Quiz</a></th><td class="column-weight">25.00 %<br>( Empty )</td><td class="column-grade">17,00</td><td class="column-range">0–20</td><td class="column-percentage">85.00 %</td><td class="column-rank">3/40</td><td class="column-average">14.20</td><td class="column-feedback"></td></tr></tbody></table>`;

export const assigns = `${head("Abc123", 42)}<table class="generaltable"><tbody>
<tr><td class="cell c0">שבוע 1</td><td class="cell c1"><a href="view.php?id=504">מטלה 1</a></td><td class="cell c2">יום חמישי, 23 נובמבר 2028, 23:59</td><td class="cell c3">הוגש למתן ציון</td><td class="cell c4">-</td></tr>
<tr><td class="cell c0"></td><td class="cell c1"><a href="view.php?id=507">מטלה 2</a></td><td class="cell c2">-</td><td class="cell c3">אין הגשה</td><td class="cell c4">-</td></tr>
</tbody></table></body></html>`;

export const upcoming = (at: number) => `${head("Abc123", 42)}<div class="eventlist"><div data-type="event" data-course-id="7" data-event-id="88" class="event m-t-1" data-event-title="מטלה 1 יעד הגשה"><div class="card"><h3 class="name d-inline-block">מטלה 1 יעד הגשה</h3><div class="description"><a href="${SITE}/calendar/view.php?view=day&amp;time=${at}">מחר</a>, 23:59<a href="${SITE}/course/view.php?id=7">מבוא</a></div><a href="${SITE}/mod/assign/view.php?id=504&amp;action=editsubmission" class="card-link">הוספת הגשה</a></div></div></div></body></html>`;

export const forums = `${head("Abc123", 42)}<table class="generaltable"><tr><td><a href="view.php?f=21">לוח הודעות</a></td><td><a href="view.php?f=21">3</a></td></tr><tr><td><a href="view.php?f=22">שאלות על התרגילים</a></td><td><a href="view.php?f=22">12</a></td></tr></table></body></html>`;
export const discussions = `${head("Abc123", 42)}<table class="discussion-list"><tbody>
<tr class="discussion" data-region="discussion-list-item" data-discussionid="301"><th scope="row" class="topic"><a class="w-100 h-100 d-block" href="${SITE}/mod/forum/discuss.php?d=301" title="המבחן נדחה">המבחן נדחה</a></th><td class="author"><div class="author-info"><div class="mb-1 line-height-3 text-truncate">ד"ר דוגמה</div><div><time data-timestamp="1762000000">1 נוב 2025</time></div></div></td><td><time data-timestamp="1762086400">2 נוב 2025</time></td><td class="replies">2</td></tr></tbody></table></body></html>`;
export const posts = `${head("Abc123", 42)}<article id="p900" class="forum-post-container" data-post-id="900" data-region="post"><div class="d-flex"><header><h3 data-region-content="forum-post-core-subject">המבחן נדחה</h3><div>מאת <a href="${SITE}/user/view.php?id=5">ד"ר דוגמה</a> - <time datetime="2025-11-01T12:00:00+02:00">יום שבת</time></div></header><div id="post-content-900" class="post-content-container"><p>המבחן נדחה בשבוע<script>steal()</script><a href="javascript:x()">כאן</a></p></div></div>
<div data-region="replies-container"><article id="p901" class="forum-post-container" data-post-id="901"><header><h3 data-region-content="forum-post-core-subject">Re</h3></header><div class="post-content-container">תודה</div></article></div></article></body></html>`;

/** What a student gets in place of a course that is not open yet. */
export const closedCourse = `<html><head><title>הודעה</title></head><body><div id="page"><div id="region-main"><div role="main"><div id="notice" class="box py-3 generalbox">קורס זה אינו זמין כרגע לסטודנטים</div><div class="continuebutton"><form action="${SITE}/"><button>המשך</button></form></div></div></div></div></body></html>`;
