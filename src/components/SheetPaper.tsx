import { useEffect, useRef, useState } from "react";
import { Markdown, OpenToggles } from "./Markdown";
import "./sheet.css";

export interface PaperGroup { unit: string; notes: { id?: string; title: string; body: string }[] }

/** Print rules for the sheet: A4, only the sheet visible. Mounted while a sheet is on screen. */
export function usePrintSheet(margin: number) {
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `@media print { @page { size: A4; margin: ${margin}mm; } body * { visibility: hidden !important; } #cheat-sheet, #cheat-sheet * { visibility: visible !important; } #cheat-sheet { zoom: 1 !important; position: absolute; inset: 0; width: auto !important; box-shadow: none !important; border: 0 !important; padding: 0 !important; } }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [margin]);
}

/** The A4 cheat sheet itself: columns of notes grouped by unit, rendered through the safe Markdown component. */
export function SheetPaper({ title, groups, cols, pt, margin, dir, titles, fit }: { title: string; groups: PaperGroup[]; cols: number; pt: number; margin: number; dir: "rtl" | "ltr"; titles: boolean; fit?: boolean }) {
  // On a phone the A4 page is shrunk to the screen width (print always uses the real size).
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    if (!fit || !box.current || typeof ResizeObserver === "undefined") return;
    const el = box.current;
    const ro = new ResizeObserver(() => setZoom(Math.min(1, el.clientWidth / 794)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);
  return (
    <div ref={box} className="overflow-x-auto">
      <div id="cheat-sheet" dir={dir} className="mx-auto bg-white text-black shadow ring-1 ring-slate-200"
        style={{ zoom: fit ? zoom : undefined, width: "210mm", minHeight: "297mm", padding: `${margin}mm`, fontSize: `${pt}pt`, lineHeight: 1.25, columnCount: cols, columnGap: "4mm", columnRule: "0.5px solid #ccc" }}>
        <div style={{ columnSpan: "all", fontWeight: 700, borderBottom: "1px solid #000", marginBottom: "2mm" }}>{title}</div>
        {groups.map((g, gi) => (
          <div key={g.unit || `-${gi}`}>
            {g.unit && <div style={{ fontWeight: 700, background: "#eee", padding: "0 1mm", margin: "1mm 0", breakAfter: "avoid" }}>{g.unit}</div>}
            {g.notes.map((n, ni) => (
              <div key={n.id ?? ni} style={{ breakInside: "avoid-column", marginBottom: "1.5mm" }}>
                {titles && n.title && <div style={{ fontWeight: 700 }}>{n.title}</div>}
                <OpenToggles value><Markdown text={n.body.replace(/\[\[([^[\]\n]{1,80})\]\]/g, "$1")} className="sheet-md" /></OpenToggles>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
