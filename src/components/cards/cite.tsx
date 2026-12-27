/** Where a card or an answer came from: a "file, p. N" reference that opens the page beside it. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { parseSourceRef } from "../../study/cite";
import { CitationPanel, type CiteTarget } from "../CitationPanel";
import { AppIcon } from "../ui/AppIcons";

/** One citation panel per view; `openRef` opens it from a "file, page" reference. */
export function useCite(courseId: string) {
  const [target, setTarget] = useState<CiteTarget | null>(null);
  const openRef = (ref?: string) => { const p = parseSourceRef(ref); if (p) setTarget({ courseId, ...p }); };
  const panel = target ? <CitationPanel target={target} onClose={() => setTarget(null)} /> : null;
  return { panel, open: setTarget, openRef };
}

/** A source reference that opens the citation panel when it can be found, plain text otherwise. */
export function SourceRef({ text, onOpen }: { text: string; onOpen: (ref: string) => void }) {
  const { t } = useTranslation();
  if (!parseSourceRef(text)) return <bdi>{text}</bdi>;
  return <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(text); }} className="act hover:text-slate-900" title={t("cite.source")}><AppIcon n="file" /> <bdi>{text}</bdi></button>;
}
