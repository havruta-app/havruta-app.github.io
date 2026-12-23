import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { useIsAdmin } from "../admin/useIsAdmin";
import { isDemo } from "../demo/mode";
import { campusesFor, setPreviewCampus } from "./registry";
import type { CampusId } from "./types";

const EVENT = "havruta:campus-preview";
/** The packs this person sees, and whether they may look at the others (demo mode and the site's owner). */
export function useCampuses(): { ids: CampusId[] | undefined; mayPreview: boolean; preview: (id: CampusId | null) => void } {
  const admin = useIsAdmin(), [, redraw] = useState(0);
  useEffect(() => { const h = () => redraw((n) => n + 1); addEventListener(EVENT, h); return () => removeEventListener(EVENT, h); }, []);
  const inst = useLiveQuery(async () => (await db.accounts.toArray()).map((a) => a.institutionId), []);
  return { ids: inst && campusesFor(inst, admin), mayPreview: admin || isDemo(), preview: (id) => { setPreviewCampus(id); dispatchEvent(new Event(EVENT)); } };
}
