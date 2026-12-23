/**
 * Reminders while Havruta is closed (off until the student turns them on in Havruta and allows notifications).
 * Havruta hands over a short list: when, the text to show, and the screen to open. It is kept in this browser only
 * (chrome.storage.local), each entry until its time, and erased when the student turns this off.
 */
export const REMIND_ALARM = "reminders";
const KEY = "reminders", MAX = 200;
const text = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

export function cleanReminders(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX).flatMap((r) => (r && Number.isFinite(r.at) && Number.isFinite(r.due) && typeof r.id === "string" && r.id && text(r.title, 1)
    ? [{ id: r.id.slice(0, 200), at: r.at, due: r.due, title: text(r.title, 120), body: text(r.body, 200), route: /^#\/[^\s]{0,300}$/.test(r.route) ? r.route : "#/" }] : []));
}

/** What to show now (one for each task, the latest), and what stays for later. A task whose time has passed is dropped. */
export function takeDue(items, now) {
  const show = new Map();
  for (const r of items) if (r.at <= now && r.due > now && !(show.get(r.id)?.at > r.at)) show.set(r.id, r);
  return { show: [...show.values()].slice(0, 5), later: items.filter((r) => r.at > now) };
}

export function createReminders({ chrome, now = Date.now }) {
  const load = async () => (await chrome.storage.local.get(KEY))[KEY] ?? { items: [], base: "" };
  const allowed = () => chrome.permissions.contains({ permissions: ["notifications"] });
  async function arm() {
    const { items } = await load(), next = Math.min(...items.map((r) => r.at));
    if (Number.isFinite(next)) await chrome.alarms.create(REMIND_ALARM, { when: Math.max(next, now() + 1000) });
    else await chrome.alarms.clear(REMIND_ALARM);
  }
  async function set(raw, base) {
    const items = cleanReminders(raw);
    if (items.length) await chrome.storage.local.set({ [KEY]: { items, base } });
    else await chrome.storage.local.remove(KEY);
    await arm();
    return items.length;
  }
  async function off() {
    await set([]);
    await chrome.permissions.remove({ permissions: ["notifications"] }).catch(() => {});
  }
  async function fire() {
    const saved = await load();
    if (!saved.items.length) return;
    if (!(await allowed())) return void (await set([]));
    const { show, later } = takeDue(saved.items, now());
    if (later.length) await chrome.storage.local.set({ [KEY]: { ...saved, items: later } }); else await chrome.storage.local.set({ [KEY]: { ...saved, items: [] } });
    for (const r of show) await chrome.notifications.create(`${r.route}\n${r.id}`, { type: "basic", iconUrl: chrome.runtime.getURL("icon128.png"), title: r.title, message: r.body });
    await arm();
  }
  async function clicked(id) {
    const { base } = await load();
    chrome.notifications.clear(id);
    if (!base) return;
    const url = base + id.split("\n")[0], tab = (await chrome.tabs.query({ url: `${base}*` }).catch(() => []))[0];
    if (!tab) return void (await chrome.tabs.create({ url }));
    await chrome.tabs.update(tab.id, { url, active: true });
    await chrome.windows?.update(tab.windowId, { focused: true }).catch(() => {});
  }
  return { allowed, set, off, fire, arm, clicked };
}
