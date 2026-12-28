/** Typing on the page: the words stand where they will stay, in the same size and colour. For text boxes and sticky notes. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isRtl } from "../staff/annotate";
import { FONT, heightOf, LINE, noteHeight, PAD, widthOf } from "./engine/draw";
import { round, type Sticky, type TextBox } from "./engine/model";
import { Ic } from "./icons";
import type { setPrefs } from "./prefs";
import { TextStyle } from "./Toolbar";

export function TextEditor({ o, px, pw, fresh, set, dark, onDone }: { o: TextBox | Sticky; px: number; /** The page's width on the screen: a note opens inside it. */ pw: number; fresh: boolean; /** Changes how the text looks. */ set: typeof setPrefs; dark?: string; onDone: (o: TextBox | Sticky | null) => void }) {
  const { t } = useTranslation(), [text, setText] = useState(o.text), ta = useRef<HTMLTextAreaElement>(null), last = useRef({ o, text }), over = useRef(false), [open, setOpen] = useState(o.k === "note" ? !!o.open : false);
  last.current = { o, text };
  const note = o.k === "note", fs = note ? 11 : o.fs, h = note ? Math.max(70, noteHeight({ ...o, text })) : heightOf({ ...o, text });
  const done = () => {
    if (over.current) return; over.current = true;
    const { o: q, text: s } = last.current;
    if (!s.trim()) return onDone(null);
    if (q.k === "note" && s === q.text && open === !!q.open) return onDone(q);
    if (q.k === "note") return onDone({ ...q, text: s, open, h: round(noteHeight({ ...q, text: s })) });
    const next: TextBox = { ...q, text: s };
    // A new box closes around its words, from the side they start on.
    if (fresh) { const w = round(widthOf(next, q.w)); if (isRtl(s)) next.x = round(q.x + q.w - w); next.w = w; }
    onDone({ ...next, h: heightOf(next) });
  };
  const ref = useRef(done); ref.current = done;
  useLayoutEffect(() => { const el = ta.current!; el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); }, []);
  // The bar stands above the box, or under it when the header is too close. A phone gives the bar the width of the screen.
  const [bar, setBar] = useState<{ low: boolean; at?: number }>({ low: o.y * px < 64 });
  useLayoutEffect(() => { const r = ta.current!.getBoundingClientRect(), s = ta.current!.closest(".ps-stage")?.getBoundingClientRect(); setBar({ low: r.top - (s?.top ?? 0) < 60, at: ta.current!.closest("[data-phone]") ? (s?.left ?? 0) + 8 - r.left : undefined }); }, []);
  const up = useRef(false); useEffect(() => { up.current = true; return () => { up.current = false; setTimeout(() => { if (!up.current) ref.current(); }); }; }, []); // the tool was changed: what was typed stays
  return (
    <div data-ui className={`ps-edit ${note ? "ps-edit-note" : ""}`} style={{ left: note ? Math.max(0, Math.min(o.x * px, pw - Math.max(o.w * px, 176))) : o.x * px, top: o.y * px, width: o.w * px, transform: !note && o.rot ? `rotate(${o.rot}deg)` : undefined, background: note ? o.c : o.bg }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) ref.current(); }}>
      {!note && <div dir={document.documentElement.dir} className="ps-textbar-at" data-below={bar.low || undefined} style={{ left: bar.at ?? Math.max(4 - o.x * px, Math.min(pw - 392 - o.x * px, (o.w * px - 388) / 2)) }} onMouseDown={(e) => { if (!(e.target as Element).closest("input")) e.preventDefault(); }}><TextStyle set={set} slim /></div>}
      <textarea ref={ta} value={text} dir="auto" aria-label={t(note ? "pdfst.noteText" : "pdfst.textText")} placeholder={t("pdfst.typeHere")} onChange={(e) => setText(e.target.value)} spellCheck={false}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); ref.current(); } }}
        style={{ height: h * px, fontFamily: FONT, fontSize: fs * px, lineHeight: LINE, padding: PAD * fs * px, color: note ? "#1e293b" : dark ?? o.c, fontWeight: !note && o.bold ? 600 : 400, fontStyle: !note && o.italic ? "italic" : undefined }} />
      {note && <label className="ps-keep"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> <Ic n="pin" /> {t("pdfst.noteOpen")}</label>}
    </div>
  );
}
