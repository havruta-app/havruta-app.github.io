/**
 * The dictionaries are the biggest thing the first screen used to wait for. The build cuts each one in two:
 * `he.json?core` has only the groups below (landing page, lock screen, menu, error card), and `he.json?rest`
 * everything else, which downloads right after. Nothing to maintain by hand except this list:
 * tests/i18nSplit.test.ts fails when a first-screen file uses a group that is not in it.
 */
export const CORE = ["a11y", "app", "cloud", "common", "courses", "crash", "demo", "focus", "footer", "lock", "modules", "nav", "outbox", "palette", "recovery", "settings", "update", "vault", "welcome"];
/** Single texts the first screen needs from big groups. */
export const CORE_KEYS = ["pair.unlockFirst", "forums.allTitle", "look.theme", "feedback.open"];

/** Texts of first-screen groups that are needed only below the fold of the landing, which waits for all the texts. */
export const LATER_KEYS = ["welcome.features", "welcome.bento", "welcome.stage", "welcome.map", "welcome.course", "welcome.kind", "welcome.steps", "welcome.cmp", "welcome.staffBody", "welcome.install"];

export function splitDict(dict) {
  const core = {}, rest = {};
  for (const [group, v] of Object.entries(dict)) (CORE.includes(group) ? core : rest)[group] = v;
  for (const key of CORE_KEYS) {
    const [group, name] = key.split(".");
    if (dict[group] && name in dict[group] && !CORE.includes(group)) (core[group] ??= {})[name] = dict[group][name];
  }
  for (const key of LATER_KEYS) {
    const [group, name] = key.split(".");
    if (!core[group] || !(name in core[group])) continue;
    core[group] = { ...core[group] }; (rest[group] ??= {})[name] = core[group][name]; delete core[group][name];
  }
  return { core, rest };
}
