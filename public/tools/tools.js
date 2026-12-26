/* The calculators of the public pages in /tools/. Everything stays in the page: nothing is sent and nothing is saved.
   The grade rules are those of src/grades/scheme.ts; tests/toolPages.test.ts compares the two. */
(function (root) {
  "use strict";
  var num = function (v) { var s = String(v == null ? "" : v).trim().replace(",", "."); return s === "" || !isFinite(+s) ? null : +s; };
  var show = function (n) { return String(Math.round(n * 100) / 100); };
  /* parts: [{ weight, score|null, magen }]. The weight that is left is the exam's. */
  function weigh(parts, e) {
    var used = parts.reduce(function (n, p) { return n + p.weight; }, 0), exam = Math.max(0, 100 - used), sum = 0, total = 0, on = [];
    parts.forEach(function (p, i) {
      if (p.score !== null && (!p.magen || p.score > e)) { sum += p.weight * p.score; total += p.weight; if (p.magen) on.push(i); }
      else if (p.magen) exam += p.weight;
    });
    return { value: exam + total > 0 ? (sum + exam * e) / (exam + total) : null, exam: exam, on: on };
  }
  function grade(parts, e, min) {
    if (min !== null && min !== undefined && e < min) return { value: e, exam: 100, on: [], failed: true };
    return weigh(parts, e);
  }
  /* The lowest exam grade, in tenths, that reaches the target. null: even 100 is not enough. */
  function need(parts, target, min) {
    for (var t = Math.ceil((min || 0) * 10); t <= 1000; t++) if (weigh(parts, t / 10).value >= target - 1e-9) return t / 10;
    return null;
  }
  function average(rows) {
    var credits = 0, sum = 0;
    rows.forEach(function (r) { if (r.credits > 0 && r.grade !== null) { credits += r.credits; sum += r.credits * r.grade; } });
    return { credits: credits, value: credits ? sum / credits : null };
  }
  function needAverage(now, credits, target, left) { return left > 0 ? (target * (credits + left) - now * credits) / left : null; }
  /* Days from `from` up to the day before the exam. The last fifth (at least one day, when there are two) is for past exams. */
  function plan(topics, from, exam) {
    var days = [], d = new Date(from.getFullYear(), from.getMonth(), from.getDate()), end = new Date(exam.getFullYear(), exam.getMonth(), exam.getDate());
    while (d < end && days.length < 400) { days.push({ date: new Date(d), topics: [], review: false }); d.setDate(d.getDate() + 1); }
    var last = days.length < 2 ? 0 : Math.max(1, Math.round(days.length / 5)), study = days.length - last;
    days.forEach(function (x, i) { x.review = i >= study; });
    if (study > 0) topics.forEach(function (t, i) { days[Math.floor((i * study) / topics.length)].topics.push(t); });
    return days;
  }
  function ics(days, title) {
    var two = function (n) { return (n < 10 ? "0" : "") + n; }, day = function (x) { return "" + x.getFullYear() + two(x.getMonth() + 1) + two(x.getDate()); };
    var safe = function (s) { return s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/[\r\n]+/g, " "); };
    var out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Havruta//Exam plan//HE"];
    days.forEach(function (x) {
      var next = new Date(x.date); next.setDate(next.getDate() + 1);
      out.push("BEGIN:VEVENT", "UID:plan-" + day(x.date) + "@havruta", "DTSTAMP:" + day(x.date) + "T000000Z", "DTSTART;VALUE=DATE:" + day(x.date), "DTEND;VALUE=DATE:" + day(next), "SUMMARY:" + safe(title(x)), "TRANSP:TRANSPARENT", "END:VEVENT");
    });
    /* A line holds up to 75 bytes; a Hebrew letter is two. */
    return out.concat("END:VCALENDAR").map(function (l) { return l.replace(/(.{35})(?=.)/g, "$1\r\n "); }).join("\r\n") + "\r\n";
  }
  var api = { num: num, show: show, weigh: weigh, grade: grade, need: need, average: average, needAverage: needAverage, plan: plan, ics: ics };
  root.HavrutaCalc = api;
  if (typeof document === "undefined") return;

  var box = document.querySelector("[data-tool]"); if (!box) return;
  var $ = function (s, from) { return (from || box).querySelector(s); };
  var all = function (s) { return Array.prototype.slice.call(box.querySelectorAll(s)); };
  var out = $(".out"), val = function (n) { var e = $("[name=" + n + "]"); return e ? num(e.value) : null; };
  function say(lines, kind) {
    out.className = "out" + (kind ? " " + kind : ""); out.textContent = "";
    lines.filter(Boolean).forEach(function (l, i) { var e = document.createElement(i === 1 && lines.big ? "strong" : "p"); e.textContent = l; out.appendChild(e); });
  }
  var big = function (a) { a.big = true; return a; };
  function rowsOf(update) {
    var list = $("[data-rows]"), tpl = $("template");
    var add = function (focus) { var r = tpl.content.firstElementChild.cloneNode(true); list.appendChild(r); if (focus) $("input", r).focus(); update(); };
    $("[data-add]").addEventListener("click", function () { add(true); });
    list.addEventListener("click", function (e) { var b = e.target.closest(".del"); if (!b) return; b.closest(".row").remove(); update(); $("[data-add]").focus(); });
    box.addEventListener("input", update); box.addEventListener("change", update); update();
  }
  var bad = function (n) { return n !== null && (n < 0 || n > 100); };
  var tools = {
    grade: function () {
      var needs = box.dataset.mode === "need";
      rowsOf(function () {
        var parts = all(".row").map(function (r, i) { return { name: $("[data-f=name]", r).value.trim() || "רכיב " + (i + 1), weight: num($("[data-f=weight]", r).value) || 0, score: num($("[data-f=score]", r).value), magen: $("[data-f=rule]", r).value === "magen" }; }).filter(function (p) { return p.weight > 0; });
        var used = parts.reduce(function (n, p) { return n + p.weight; }, 0), min = val("min"), exam = val("exam"), target = val("target"), table = $("[data-table]");
        if (table) table.hidden = true;
        $("[data-left]").textContent = show(Math.max(0, 100 - used)) + "%";
        if (used > 100) return say(["המשקלים מגיעים ל-" + show(used) + "%. הם צריכים להיות עד 100%."], "bad");
        if (parts.some(function (p) { return p.weight < 0 || bad(p.score); }) || bad(min) || bad(exam) || bad(target)) return say(["ציונים ומשקלים צריכים להיות בין 0 ל-100."], "bad");
        var open = parts.filter(function (p) { return p.score === null; }).map(function (p) { return p.name; });
        var note = open.length ? "בלי ציון: " + open.join(", ") + ". רכיב תקף בלי ציון לא נספר בינתיים, ומגן בלי ציון עובר למבחן." : "";
        var names = function (on) { return on.map(function (i) { return parts[i].name; }).join(", "); };
        if (needs) {
          if (target === null) return say(["כתבו איזה ציון סופי אתם רוצים."]);
          if (weigh(parts, 100).exam <= 0) return say(["אין כאן משקל למבחן, אז אין מה לחשב."]);
          var n = need(parts, target, min);
          table.hidden = false; var body = $("tbody", table); body.textContent = "";
          for (var e = 50; e <= 100; e += 10) { var g = grade(parts, e, min), tr = document.createElement("tr"); [String(e), show(g.value), g.failed ? "מתחת למינימום במבחן" : names(g.on) || "–"].forEach(function (x) { var td = document.createElement("td"); td.textContent = x; tr.appendChild(td); }); body.appendChild(tr); }
          if (n === null) return say(["גם 100 במבחן לא מספיק ל-" + show(target) + ".", "הציון הכי גבוה שאפשר: " + show(weigh(parts, 100).value), note], "bad");
          if (n === 0) return say(["כבר הגעתם ל-" + show(target) + ", בכל ציון במבחן.", note], "good");
          var w = weigh(parts, n);
          return say(big(["כדי לסיים עם " + show(target) + " צריך במבחן לפחות", String(n), w.on.length ? "בציון הזה המגן נספר: " + names(w.on) : "", min !== null && n <= min ? "זה המינימום שצריך כדי לעבור את המבחן עצמו." : "", note]), "good");
        }
        if (exam === null) return say(["כתבו את ציון המבחן, או ציון שאתם מעריכים שתקבלו."]);
        var r = grade(parts, exam, min);
        if (r.value === null) return say(["הוסיפו רכיבים או ציון מבחן."]);
        if (r.failed) return say(big(["הציון הסופי", show(r.value), "ציון המבחן נמוך מהמינימום (" + show(min) + "), ולכן המגן והתרגילים לא נספרים."]), "bad");
        var without = weigh(parts.map(function (p) { return p.magen ? { weight: p.weight, score: null, magen: true } : p; }), exam).value, gain = r.value - without;
        say(big(["הציון הסופי", show(r.value), r.on.length ? "המגן עזר: " + names(r.on) + ". בלעדיו הציון היה " + show(without) + " (הבדל של " + show(gain) + ")." : parts.some(function (p) { return p.magen && p.score !== null; }) ? "המגן לא נספר, כי ציון המבחן לא נמוך ממנו." : "", "המבחן שווה כאן " + show(r.exam) + "% מהציון.", note]), "good");
      });
    },
    average: function () {
      rowsOf(function () {
        var rows = all(".row").map(function (r) { return { credits: num($("[data-f=credits]", r).value) || 0, grade: num($("[data-f=grade]", r).value) }; });
        var target = val("target"), left = val("left"), a = average(rows);
        if (rows.some(function (r) { return r.credits < 0 || bad(r.grade); }) || bad(target) || (left !== null && left < 0)) return say(["ציון הוא בין 0 ל-100, ונקודות זכות הן מספר חיובי."], "bad");
        if (a.value === null) return say(["כתבו נקודות זכות וציון לקורס אחד לפחות."]);
        var more = "";
        if (target !== null && left) { var n = needAverage(a.value, a.credits, target, left); more = n > 100 ? "גם עם 100 בכל " + show(left) + " הנקודות שנשארו לא מגיעים ל-" + show(target) + "." : n <= 0 ? "ל-" + show(target) + " כבר הגעתם, בכל ציון בהמשך." : "כדי לסיים עם " + show(target) + " צריך ממוצע של " + show(Math.ceil(n * 100 - 1e-6) / 100) + " ב-" + show(left) + " הנקודות שנשארו."; }
        say(big(["הממוצע המשוקלל", show(a.value), "על " + show(a.credits) + " נקודות זכות.", more]), "good");
      });
    },
    plan: function () {
      var list = $(".days"), save = $("[data-save]"), days = [];
      var title = function (x) { return x.topics.length ? "ללמוד: " + x.topics.join(", ") : x.review ? "מבחן מהעבר וחזרה על טעויות" : "חזרה על מה שכבר למדתם"; };
      var local = function (d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
      var now = new Date(), date = $("[name=exam]"); date.min = local(new Date(now.getTime() + 864e5)); if (!date.value) date.value = local(new Date(now.getTime() + 14 * 864e5));
      var update = function () {
        var topics = $("[name=topics]").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 200), p = date.value.split("-"), exam = new Date(+p[0], p[1] - 1, +p[2]);
        days = date.value && topics.length ? plan(topics, new Date(), exam) : []; list.textContent = ""; save.hidden = !days.length;
        if (!topics.length) return say(["כתבו את נושאי הקורס, כל נושא בשורה."]);
        if (!days.length) return say(["בחרו תאריך מבחן, ממחר והלאה."]);
        days.forEach(function (x) { var li = document.createElement("li"), b = document.createElement("b"); b.textContent = x.date.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long" }); li.appendChild(b); li.appendChild(document.createTextNode(title(x))); list.appendChild(li); });
        var most = Math.max.apply(null, days.map(function (x) { return x.topics.length; }));
        say([days.length === 1 ? "נשאר יום אחד." : "נשארו " + days.length + " ימים, עד " + (most === 1 ? "נושא אחד" : most + " נושאים") + " ביום.", days.length > 1 ? "הימים האחרונים שמורים למבחנים מהעבר." : ""], "good");
      };
      save.addEventListener("click", function () { var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics(days, title)], { type: "text/calendar" })); a.download = "exam-plan.ics"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); });
      box.addEventListener("input", update); update();
    },
    pomodoro: function () {
      var clock = $(".clock"), go = $("[data-go]"), state = $("[data-state]"), done = 0, rest = false, left = 0, end = 0, timer = 0, audio = null, page = document.title;
      var len = function () { return $("[name=preset]").value.split("/")[rest ? 1 : 0] * 60; };
      var draw = function () { var s = Math.max(0, Math.ceil(left)), t = Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); clock.textContent = t; document.title = timer ? t + " · " + (rest ? "הפסקה" : "לימוד") : page; go.textContent = timer ? "השהיה" : "התחלה"; state.textContent = (rest ? "הפסקה" : "לימוד") + (done ? " · סבבים שהושלמו: " + done : ""); };
      var stop = function () { clearInterval(timer); timer = 0; };
      var beep = function () { if (!audio) return; var o = audio.createOscillator(), g = audio.createGain(); o.connect(g); g.connect(audio.destination); o.frequency.value = 660; g.gain.setValueAtTime(0.2, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 1); o.start(); o.stop(audio.currentTime + 1); };
      var tick = function () { left = (end - Date.now()) / 1000; if (left <= 0) { beep(); if (!rest) done++; rest = !rest; left = len(); end = Date.now() + left * 1000; } draw(); };
      var reset = function () { stop(); rest = false; left = len(); draw(); };
      go.addEventListener("click", function () { if (timer) { left = (end - Date.now()) / 1000; stop(); } else { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) { /* no sound */ } end = Date.now() + left * 1000; timer = setInterval(tick, 250); } draw(); });
      $("[data-reset]").addEventListener("click", reset); $("[name=preset]").addEventListener("change", reset); reset();
    }
  };
  tools[box.dataset.tool]();
})(typeof window === "undefined" ? globalThis : window);
