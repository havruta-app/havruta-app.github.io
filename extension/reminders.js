/**
 * Reminders while Havruta is closed (off until the student turns them on in Havruta and allows notifications).
 * Havruta hands over a short list: when, the text to show, and the screen to open. It is kept in this browser only
 * (chrome.storage.local), each entry until its time, and erased when the student turns this off.
 */
export const REMIND_ALARM = "reminders";
const KEY = "reminders", BASE = "appBase", MAX = 200;
const text = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

export function cleanReminders(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX).flatMap((r) => (r && Number.isFinite(r.at) && Number.isFinite(r.due) && typeof r.id === "string" && r.id && text(r.title, 1)
    ? [{ id: r.id.slice(0, 200), at: r.at, due: r.due, title: text(r.title, 120), body: text(r.body, 200), route: /^#\/[^\s]{0,300}$/.test(r.route) ? r.route : "#/" }] : []));
}

/** The nearest tasks, for the toolbar button. */
export const cleanNext = (raw) => (Array.isArray(raw) ? raw : []).slice(0, 30).flatMap((r) => (r && Number.isFinite(r.due) && text(r.title, 1)
  ? [{ due: r.due, title: text(r.title, 120), body: text(r.body, 100), route: /^#\/[^\s]{0,300}$/.test(r.route) ? r.route : "#/" }] : []));

/** What to show now (one for each task, the latest), and what stays for later. A task whose time has passed is dropped. */
export function takeDue(items, now) {
  const show = new Map();
  for (const r of items) if (r.at <= now && r.due > now && !(show.get(r.id)?.at > r.at)) show.set(r.id, r);
  return { show: [...show.values()].slice(0, 5), later: items.filter((r) => r.at > now) };
}

export function createReminders({ chrome, now = Date.now }) {
  const load = async () => (await chrome.storage.local.get(KEY))[KEY] ?? { items: [], next: [] };
  const base = async () => (await chrome.storage.local.get(BASE))[BASE] ?? "";
  const allowed = () => chrome.permissions.contains({ permissions: ["notifications"] });
  /** How many tasks are due within a day, on the toolbar button. */
  async function badge() {
    const n = (await load()).next.filter((r) => r.due > now() && r.due < now() + 86_400_000).length;
    await chrome.action?.setBadgeBackgroundColor?.({ color: "#b45309" });
    await chrome.action?.setBadgeText({ text: n ? String(n) : "" });
  }
  async function arm() {
    await badge();
    const { items } = await load(), next = Math.min(...items.map((r) => r.at));
    if (Number.isFinite(next)) await chrome.alarms.create(REMIND_ALARM, { when: Math.max(next, now() + 1000) });
    else await chrome.alarms.clear(REMIND_ALARM);
  }
  async function set(raw, list) {
    const items = cleanReminders(raw), next = cleanNext(list);
    if (items.length || next.length) await chrome.storage.local.set({ [KEY]: { items, next } });
    else await chrome.storage.local.remove(KEY);
    await arm();
    return items.length;
  }
  const off = () => set([]);
  const show = (r) => chrome.notifications.create(`${r.route}\n${r.id}`, { type: "basic", iconUrl: chrome.runtime.getURL("icon128.png"), title: r.title, message: r.body });
  async function fire() {
    const saved = await load();
    if (!saved.items.length) return;
    if (!(await allowed())) return void (await set([]));
    const { show: due, later } = takeDue(saved.items, now());
    await chrome.storage.local.set({ [KEY]: { ...saved, items: later } });
    for (const r of due) await show(r);
    await arm();
  }
  async function clicked(id) {
    chrome.notifications.clear(id);
    await open(id.split("\n")[0]);
  }
  async function open(route) {
    const app = await base();
    if (!app) return;
    const url = app + route, tab = (await chrome.tabs.query({ url: `${app}*` }).catch(() => []))[0];
    if (!tab) return void (await chrome.tabs.create({ url }));
    await chrome.tabs.update(tab.id, { url, active: true });
    await chrome.windows?.update(tab.windowId, { focused: true }).catch(() => {});
  }
  const from = (address) => chrome.storage.local.set({ [BASE]: address });
  return { allowed, set, off, fire, arm, badge, clicked, open, from, show, load };
}
