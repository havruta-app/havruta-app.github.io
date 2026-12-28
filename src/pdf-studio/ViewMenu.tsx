/** The "⋯" of the studio: how the pages stand, the page in use, and what is done with the file. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ic } from "./icons";
import { setPrefs, usePrefs, type Flow } from "./prefs";

export interface Act { icon: string; label: string; run: () => void; on?: boolean }
const FLOWS: [Flow, string][] = [["v", "flowV"], ["h", "flowH"], ["2", "flow2"]];
export function ViewMenu({ tiles, rows, phone }: { /** What is looked for most, as large buttons. */ tiles: Act[]; rows: Act[]; phone: boolean }) {
  const { t } = useTranslation(), p = usePrefs(), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; box.current?.querySelector<HTMLElement>(".ps-menu button")?.focus({ preventScroll: true }); const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; addEventListener("pointerdown", away, true); return () => removeEventListener("pointerdown", away, true); }, [open]);
  const key = (e: React.KeyboardEvent) => {
    if (!open) return; if (e.key === "Escape") { e.stopPropagation(); setOpen(false); box.current?.querySelector("button")?.focus(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLElement>(".ps-menu button")]; all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus(); }
  };
  const btn = (x: Act, tile: boolean) => <button key={x.label} type="button" className={tile ? "ps-tile" : "ps-row"} aria-pressed={x.on} onClick={() => { setOpen(false); x.run(); }}><Ic n={x.icon} /><span>{x.label}</span>{!tile && x.on && <Ic n="check" />}</button>;
  return (
    <div ref={box} className="ps-menu-box" onKeyDown={key}>
      <button type="button" className="ps-h" aria-haspopup="dialog" aria-expanded={open} aria-label={t("pdfst.menu")} title={t("pdfst.menu")} onClick={() => setOpen(!open)}><Ic n="dots" /></button>
      {open && <div className="ps-menu" role="dialog" aria-label={t("pdfst.menu")} data-testid="ps-menu">
        <div className="ps-tiles">{tiles.map((x) => btn(x, true))}</div>
        <span className="ps-seg" data-words role="radiogroup" aria-label={t("pdfst.flow.title")}>{FLOWS.filter(([k]) => !phone || k !== "2").map(([k, icon]) => <button key={k} type="button" role="radio" aria-checked={p.flow === k} onClick={() => setPrefs({ flow: k })}><Ic n={icon} /><span>{t(`pdfst.flow.${k}`)}</span></button>)}</span>
        <div className="ps-rows">{rows.map((x) => btn(x, false))}</div>
      </div>}
    </div>
  );
}
