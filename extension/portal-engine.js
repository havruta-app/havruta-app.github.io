/**
 * Finds deadlines in a page or an ICS calendar, following selectors.json. Classic script (content scripts are not modules):
 * exposes globalThis.HavrutaPortals. The page is parsed without running its scripts or loading its pictures, and only
 * a title, a date and a link leave this file: no names, grades or other text of the page.
 */
(() => {
  const clean = (s, max = 200) => (s ?? "").replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

  /** An element's text with a space between its parts: textContent glues table cells, so "HW 2" next to "3.4.27" would read as 23.4.27. */
  const textOf = (el) => (!el ? "" : el.nodeType === 3 ? el.data : /^(script|style|template)$/i.test(el.nodeName) ? "" : [...el.childNodes].map(textOf).join(" "));

  /** Israel time to unix seconds, summer time included. */
  function israel(y, m, d, h, min) {
    const utc = Date.UTC(y, m - 1, d, h, min);
    const off = (at) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at;
    };
    return (utc - off(utc - off(utc))) / 1000;
  }
  function toUnix(g) {
    let y = Number(g.y), h = g.h === undefined ? 23 : Number(g.h);
    const m = Number(g.m), d = Number(g.d), min = g.h === undefined ? 59 : Number(g.min ?? 0), ap = g.ap?.toLowerCase();
    if (y < 100) y += 2000;
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h === 24) return toUnix({ y, m, d, h: 23, min: 59 }); // "until 24:00" is the end of that day
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate() || h > 23 || min > 59) return null;
    return israel(y, m, d, h, min);
  }
  const DUE = /(?<!\p{L})(?:due|deadline|closes|until|submit by|submission|[והל]{0,2}הגשה|להגיש|עד)(?!\p{L})/giu;
  const NOT = /answers|solution|open|publish|posted|פתרונ|פורסם|פרסום|פתיחה|נפתח/i;
  const isDue = (s) => s.search(DUE) >= 0 && !NOT.test(s); // search, unlike test, leaves no position behind in the shared pattern
  /** The dates written in a text, in order. */
  function dates(text, patterns) {
    for (const p of patterns) {
      const all = [...text.matchAll(new RegExp(p, "gi"))].map((m) => ({ at: toUnix(m.groups ?? {}), i: m.index })).filter((x) => x.at !== null);
      if (all.length) return all;
    }
    return [];
  }
  // "late submission until", "grades until", "appeals until" are other dates.
  const OTHER = /(?:late|grades?|appeals?|extension|באיחור|מאוחרת|ציונים|ערעור\p{L}*|הארכה)[^.;\d]{0,20}$/iu;
  /** The first date that comes right after a word like "due". A date with no such word is not a deadline: it may be when a page was published. */
  function findDate(text, patterns) {
    const all = dates(text, patterns);
    for (const w of text.matchAll(DUE)) {
      const end = w.index + w[0].length, next = all.find((x) => x.i >= end), between = next && text.slice(end, next.i);
      if (next && between.length <= 60 && !NOT.test(between) && !/late|באיחור|מאוחרת/i.test(between) && !OTHER.test(text.slice(0, w.index))) return next.at;
    }
    return null;
  }
  /** In a table, the date in a column whose heading says "due". Undefined without such a column, null when it holds no date. */
  function columnDate(row, patterns) {
    const head = row.closest("table")?.querySelector("tr");
    if (!head || head === row) return undefined;
    const cells = [...row.children], at = [...head.children].flatMap((h, i) => (isDue(clean(textOf(h))) && cells[i] ? [clean(textOf(cells[i]), 400)] : []));
    if (!at.length) return undefined;
    for (const text of at) { const d = findDate(text, patterns) ?? (NOT.test(text) ? null : dates(text, patterns)[0]?.at ?? null); if (d) return d; }
    return null;
  }

  /** A button's text is not a task's name: then the first cell with words, that is not a date, is. */
  const BUTTON = /^(?:submit|submission|view|open|details?|download|link|here|edit|upload|הגשה|להגשה|הגש|צפייה|לצפייה|פרטים|הורדה|קישור|כאן|פתיחה|עריכה)$/i;
  const titleOf = (row, el, patterns) => {
    const t = clean(textOf(el));
    if (t && !BUTTON.test(t)) return t;
    return [...row.children].map((c) => clean(textOf(c))).find((x) => /\p{L}/u.test(x) && !BUTTON.test(x) && !dates(x, patterns).length) ?? t;
  };

  /** The link without anything that could identify the student or the session. Null when it leaves the site. */
  function safeLink(href, base) {
    try {
      const u = new URL(href, base);
      if (u.protocol !== "https:" || u.origin !== new URL(base).origin) return null;
      for (const [k, v] of [...u.searchParams]) if (/key|token|sess|sid|user|auth|pass|ticket|student|^tz$/i.test(k) || /^\d{9}$/.test(v)) u.searchParams.delete(k);
      u.pathname = u.pathname.replace(/;[^/]*/g, "");
      u.hash = ""; u.username = ""; u.password = "";
      return u.toString();
    } catch { return null; }
  }
  const first = (el, sels) => { for (const s of sels) { try { const x = el.querySelector(s); if (x) return x; } catch { /* a selector this browser does not know */ } } return null; };

  function fromIcs(text, base) {
    const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/), out = [];
    let ev = null, inner = 0;
    for (const l of lines) {
      if (/^BEGIN:(VEVENT|VTODO)/i.test(l)) ev = {};
      else if (ev && /^BEGIN:/i.test(l)) inner++; // an alarm inside the event has a title of its own
      else if (inner) { if (/^END:/i.test(l)) inner--; }
      else if (ev && /^RRULE/i.test(l)) ev.repeats = true; // a weekly class, not a deadline
      else if (/^END:(VEVENT|VTODO)/i.test(l)) { if (ev?.title && ev.due && !ev.repeats) out.push({ externalId: ev.uid || ev.title, title: ev.title, due: ev.due, url: ev.url ?? safeLink(base, base) }); ev = null; }
      else if (ev) {
        const m = /^([A-Z-]+)([^:]*):(.*)$/i.exec(l), k = m?.[1].toUpperCase(), un = (s) => clean(s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1"));
        if (k === "SUMMARY") ev.title = un(m[3]);
        else if (k === "UID") ev.uid = clean(m[3]);
        else if (k === "URL") ev.url = safeLink(m[3], base);
        else if (k === "DUE" || k === "DTSTART" || k === "DTEND") {
          const x = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z)?)?/.exec(m[3]);
          // DUE wins; an event's end is its deadline; an all-day event ends on its first day.
          if (x && (k === "DUE" || !ev.fixed) && !(k === "DTEND" && !x[4])) { ev.due = x[6] ? Date.UTC(+x[1], x[2] - 1, +x[3], +x[4], +x[5]) / 1000 : toUnix({ y: x[1], m: x[2], d: x[3], h: x[4], min: x[5] }); ev.fixed = k === "DUE" || (k === "DTEND"); }
        }
      }
    }
    return out;
  }

  function fromHtml(text, rules, base) {
    const doc = new DOMParser().parseFromString(text, "text/html");
    for (const sel of rules.rows) {
      let rows; try { rows = [...doc.querySelectorAll(sel)].slice(0, 500); } catch { continue; }
      const out = [];
      for (const row of rows) {
        if (row.querySelector(sel)) continue; // the innermost row, not a table around tables
        const a = first(row, rules.link), t = titleOf(row, first(row, rules.title) ?? a, rules.dates), dueEl = first(row, rules.due);
        const inColumn = columnDate(row, rules.dates), dueText = dueEl && clean(`${dueEl.getAttribute("datetime") ?? ""} ${textOf(dueEl)}`, 400);
        const due = (dueEl && (/due|deadline/i.test(dueEl.className) ? dates(dueText, rules.dates)[0]?.at : findDate(dueText, rules.dates))) ?? (inColumn === undefined ? findDate(clean(textOf(row), 400), rules.dates) : inColumn);
        if (!t || !due || !/\p{L}/u.test(t)) continue;
        const url = (a && safeLink(a.getAttribute("href"), base)) || safeLink(base, base), u = new URL(url);
        // Address and title together, whatever else is on the page: several tasks may share one "submit" address.
        out.push({ externalId: `${u.pathname}${u.search}#${t}`, title: t, due, url });
      }
      if (out.length) return { items: out };
    }
    return { items: [], login: !!doc.querySelector('input[type="password"]') };
  }

  /** → { items } or { error: "LOGIN" } */
  function parse(text, rules, base) {
    const r = /^\s*BEGIN:VCALENDAR/i.test(text) ? { items: fromIcs(text, base) } : fromHtml(text, rules, base);
    if (r.login) return { error: "LOGIN" };
    const seen = new Set();
    return { items: r.items.filter((x) => !seen.has(x.externalId) && seen.add(x.externalId)).slice(0, 200) };
  }
  globalThis.HavrutaPortals = { parse };
})();
