/** The studio inside a notebook, beside its files. One place at a time writes on a file (useClaim), as on its own screen. */
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { Alert, Button } from "../components/ui";
import { db } from "../db/db";
import { useClaim } from "../workspace/claim";
import { useInUse } from "../workspace/pane";
import { use, type Session } from "./session";
import Studio from "./Studio";

export default function Embedded({ id, onBack, onOpen, chip, onChip, lead }: { id: string; onBack: () => void; onOpen: (id: string) => void; chip?: string; onChip?: () => void; lead?: ReactNode }) {
  const { t } = useTranslation(), inUse = useInUse(), rec = useLiveQuery(async () => { const f = await db.myFiles.get(id); return f && { id, name: f.name, courseId: f.courseId }; }, [id]), { takenBy, goThere } = useClaim(`pdf:${id}`), [s, setS] = useState<Session | null>(null), known = !!rec;
  useEffect(() => { if (!rec || takenBy) return; const u = use(rec); setS(u.s); return () => { setS(null); u.leave(); }; }, [id, known, !!takenBy]); // eslint-disable-line react-hooks/exhaustive-deps
  if (takenBy) return <div className="space-y-3 p-4"><Alert tone="info">{t("pdfst.otherPane")}</Alert><Button onClick={goThere}>{t("pdfst.goThere")}</Button></div>;
  return <div className="nb-studio ps-pane">{s && s.id === id && rec && <Studio key={id} s={s} courseId={rec.courseId} inUse={inUse} onBack={onBack} onOpen={onOpen} chip={chip} onChip={onChip} lead={lead} />}</div>;
}
