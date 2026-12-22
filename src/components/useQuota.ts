import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { quotaKey, quotaStatus, type QuotaRules, type QuotaStatus } from "../grades/quota";

export const useQuotaRules = (courseId: string): QuotaRules => useLiveQuery(() => getKV<QuotaRules>(quotaKey(courseId), {}), [courseId]) ?? {};
export const saveQuotaRules = (courseId: string, rules: QuotaRules) => setKV(quotaKey(courseId), rules);

/** Every course's rules at once (the grades page). */
export const useAllQuotaRules = (): Record<string, QuotaRules> => useLiveQuery(async () =>
  Object.fromEntries((await db.kv.where("key").startsWith(quotaKey("")).toArray()).map((r) => [r.key.slice(quotaKey("").length), r.value as QuotaRules])), []) ?? {};

export const useQuotaStatus = (courseId: string): QuotaStatus[] => useLiveQuery(async () => {
  const rules = await getKV<QuotaRules>(quotaKey(courseId), {});
  if (!Object.values(rules).some((r) => r.required)) return [];
  const [items, assignments] = await Promise.all([db.grades.where("courseId").equals(courseId).toArray(), db.assignments.where("courseId").equals(courseId).toArray()]);
  return quotaStatus(items, assignments, rules);
}, [courseId]) ?? [];
