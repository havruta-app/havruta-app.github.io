/** The note's Markdown itself, for whoever likes it: a text box with buttons, Enter that continues lists, and [[ suggestions. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { normalize } from "../../search/fuzzy";
import { wikiQuery } from "../../notes/notes";
import { applyEdit, blockEdit, boxEdit, enterEdit, lineEdit, wrapEdit, type Edit } from "../../notes/edit";
import { OverflowMenu } from "../OverflowMenu";
import { AppIcon, type IconName } from "../ui/AppIcons";
import type { WikiOption } from "./RichEditor";

/** Inside a code block, `code` or a formula, where [[ is just brackets. */
function inCode(s: string, at: number): boolean {
  const before = s.slice(0, at), line = before.slice(before.lastIndexOf("\n") + 1);
  return (before.match(/^\s*(?:```|~~~)/gm)?.length ?? 0) % 2 === 1 || (before.match(/\$\$/g)?.length ?? 0) % 2 === 1 || (line.replace(/\$\$/g, "").match(/`/g)?.length ?? 0) % 2 === 1;
}

export function RawEditor({ value: body, onChange: setBody, options: all, onNew, onCard, onSave, onLeave }: { value: string; onChange: (md: string) => void; options: WikiOption[]; onNew: (title: string) => void; onCard: (md: string) => void; onSave: () => void; onLeave: () => void }) {
  const { t } = useTranslation();
  const [cursor, setCursor] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const query = wikiQuery(body, cursor);
  const suggestions = query === null ? [] : all.filter((n) => normalize(n.title).includes(normalize(query))).slice(0, 7);
  const options = query === null ? [] : [...suggestions.map((n) => ({ title: n.title, where: n.where ?? "", fresh: false })), ...(query.trim() && !all.some((n) => normalize(n.title) === normalize(query)) ? [{ title: query.trim(), where: "", fresh: true }] : [])];
  // An existing note is chosen from the start; making a new one takes an arrow or a tap, so "[[1, 2" stays text.
  const first = suggestions.length ? 0 : -1;
  const [hot, setHot] = useState(first), [shut, setShut] = useState(false);
  useEffect(() => { setHot(first); if (query === null) setShut(false); }, [query, first]);
  const linking = query !== null && !shut && !/^[^[\]\n]*\]\]/.test(body.slice(cursor)) && !inCode(body, cursor);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => { const el = listRef.current?.children[hot] as HTMLElement | undefined, box = listRef.current; if (el && box) box.scrollTop = Math.max(0, el.offsetTop - box.clientHeight / 2); }, [hot]);

  /** Every button goes through the text box itself, so undo works for buttons and typing alike. */
  function edit(make: (s: string, a: number, b: number) => Edit | null) {
    const el = ta.current; if (!el) return false;
    const e = make(el.value, el.selectionStart, el.selectionEnd);
    if (!e) return false;
    applyEdit(el, e); setCursor(e.b);
    return true;
  }
  const stepHistory = (cmd: "undo" | "redo") => { ta.current?.focus(); document.execCommand(cmd); };
  const TOOLS: [string, IconName | null, string, () => void][] = [
    ["undo", "undo", "", () => stepHistory("undo")], ["redo", "redo", "", () => stepHistory("redo")],
    ["heading", null, "H", () => edit((s, a, b) => lineEdit(s, a, b, "h"))], ["bold", null, "B", () => edit((s, a, b) => wrapEdit(s, a, b, "**"))],
    ["bullets", null, "•", () => edit((s, a, b) => lineEdit(s, a, b, "ul"))], ["check", "checkSquare", "", () => edit((s, a, b) => lineEdit(s, a, b, "check"))],
    ["math", null, "∑", () => edit((s, a, b) => wrapEdit(s, a, b, "$"))], ["mathBlock", null, "$$", () => edit((s, a, b) => blockEdit(s, a, b, "$$"))],
    ["block", "code", "", () => edit((s, a, b) => blockEdit(s, a, b, "```"))], ["toggle", "chevron", "", () => edit((s, a, b) => boxEdit(s, a, b, "[!toggle]-", t("notes.toggleTitle")))], ["link", null, "[[ ]]", () => edit((s, a, b) => wrapEdit(s, a, b, "[[", "]]"))],
  ];
  const MORE: { k: string; icon: IconName; run: () => void }[] = [
    { k: "card", icon: "layers", run: () => { const el = ta.current; if (el) onCard(el.value.slice(el.selectionStart, el.selectionEnd).trim() || el.value.slice(el.value.lastIndexOf("\n", el.selectionStart - 1) + 1).split("\n")[0].trim()); } },
    { k: "callout", icon: "bulb", run: () => edit((s, a, b) => boxEdit(s, a, b, "[!note]", t("notes.calloutTitle"))) },
    { k: "italic", icon: "write", run: () => edit((s, a, b) => wrapEdit(s, a, b, "*")) }, { k: "numbers", icon: "rows", run: () => edit((s, a, b) => lineEdit(s, a, b, "ol")) },
    { k: "quote", icon: "quote", run: () => edit((s, a, b) => lineEdit(s, a, b, "quote")) }, { k: "code", icon: "code", run: () => edit((s, a, b) => wrapEdit(s, a, b, "`")) },
  ];
  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (linking && options.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHot(e.key === "ArrowDown" ? (hot + 1) % options.length : (hot <= 0 ? options.length : hot) - 1); return; }
      if (options[hot] && (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey))) { e.preventDefault(); pick(options[hot]); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setShut(true); return; }
    }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (mod && !e.shiftKey && e.code === "KeyB") { e.preventDefault(); edit((s, a, b) => wrapEdit(s, a, b, "**")); }
    else if (mod && !e.shiftKey && e.code === "KeyI") { e.preventDefault(); edit((s, a, b) => wrapEdit(s, a, b, "*")); }
    else if (mod && e.code === "KeyS") { e.preventDefault(); onSave(); }
    else if (e.key === "Enter" && !e.shiftKey && !mod && e.currentTarget.selectionStart === e.currentTarget.selectionEnd && edit((s, a) => enterEdit(s, a))) e.preventDefault();
  }
  function pick({ title, fresh }: { title: string; fresh: boolean }) {
    edit((s) => { const from = s.slice(0, cursor).lastIndexOf("[["), at = from + title.length + 4; return { from, to: cursor, text: `[[${title}]]`, a: at, b: at }; });
    if (fresh) onNew(title);
  }

  return (
    <div className="relative min-w-0">
      <div className="sticky top-14 z-10 -mx-1 mb-1 flex bg-slate-50 px-1 py-1" role="toolbar" aria-label={t("notes.toolbar")}>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-0.5 lg:flex-wrap">
        {TOOLS.map(([k, icon, l, run]) => (
          <button key={k} type="button" onMouseDown={(e) => e.preventDefault()} onClick={run} title={t(`notes.tool.${k}`)} aria-label={t(`notes.tool.${k}`)}
            className={`min-h-10 min-w-10 shrink-0 rounded-lg bg-white px-2 text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 lg:min-h-9 lg:min-w-9 ${k === "bold" ? "font-bold" : k === "italic" ? "font-serif italic" : ""}`}>{icon ? <AppIcon n={icon} /> : <bdi dir="ltr">{l}</bdi>}</button>
        ))}
        </div>
        <OverflowMenu label={t("notes.moreTools")} items={MORE.map((x) => ({ icon: x.icon, label: t(x.k === "card" ? "studio.toCard" : `notes.tool.${x.k}`), run: x.run }))} />
      </div>
      <textarea ref={ta} value={body} aria-controls={linking && options.length ? "wiki-options" : undefined} aria-autocomplete="list" aria-activedescendant={linking && options[hot] ? `wiki-${hot}` : undefined} dir="auto" spellCheck aria-label={t("notes.body")}
        onChange={(e) => { setBody(e.target.value); setCursor(e.target.selectionStart); }}
        onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
        onKeyDown={onKey} onBlur={onLeave}
        placeholder={t("notes.placeholder")}
        className="min-h-[50dvh] w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-sm leading-6 outline-none focus:ring-2 focus:ring-brand-300" />
      {linking && options.length > 0 && (
        <ul id="wiki-options" ref={listRef} role="listbox" aria-label={t("notes.linkTo")} className="absolute inset-x-3 bottom-3 z-10 max-h-48 overflow-y-auto rounded-xl bg-white p-1 text-sm shadow-lg ring-1 ring-slate-200">
          {options.map((o, i) => <li key={i} id={`wiki-${i}`} role="option" aria-selected={i === hot}
            onMouseDown={(e) => { e.preventDefault(); pick(o); }} className={`flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 lg:min-h-9 ${i === hot ? "bg-brand-100" : "hover:bg-brand-50"} ${o.fresh ? "text-brand-700" : ""}`}>
            <AppIcon n={o.fresh ? "plus" : "file"} /> <bdi className="min-w-0 truncate">{o.fresh ? t("notes.newLink", { title: o.title }) : o.title}</bdi>{o.where && <small className="ms-auto truncate text-slate-500">{o.where}</small>}</li>)}
        </ul>
      )}
    </div>
  );
}
