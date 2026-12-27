/**
 * Writing in a note as in any writing app: what is on the page is what it looks like, and the file underneath stays Markdown
 * (rich.ts). The browser types and selects; everything that changes the shape of the page (Enter, joining, lists, marks,
 * pasting) is done here, so all browsers do the same and one undo covers it all.
 */
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { loadKatex, MathTex, safeHref } from "../Markdown";
import { normalize } from "../../search/fuzzy";
import { wikiQuery } from "../../notes/notes";
import { INLINE } from "../Markdown";
import { AppIcon, type IconName } from "../ui/AppIcons";
import { Modal } from "../Modal";
import { toast } from "../fx";
import { Button, Input, Textarea } from "../ui";
import { boxEl, codeOf, el, htmlToMd, inlineDom, inlineMd, itemEl, mathBlockEl, mathEl, preEl, tableEl, toDom, toMd, wikiEl, ZW, type ItemKind } from "./rich";
import "./notes.css";

export interface RichHandle { focus: () => void }
export interface WikiOption { id: string; title: string; where?: string }
type Mark = "strong" | "em" | "u" | "mark" | "code";
type Ask = { kind: "math"; tex: string; block: boolean; at: HTMLElement | null } | { kind: "link"; href: string };
interface Snap { nodes: Node[]; sel: number[][] | null }

const LEAF = "p,h1,h2,h3,h4,li,pre,td";
const strong = (s: string) => /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.exec(s)?.index ?? Infinity;
const latin = (s: string) => /[A-Za-z\u00c0-\u024f\u0370-\u052f]/.exec(s)?.index ?? Infinity;
const empty = (e: Element) => !e.querySelector("[data-tex],[data-wiki]") && !(e.textContent ?? "").replace(/\u200b/g, "").trim();

export function RichEditor({ value, onChange, options, onWiki, onNew, onCard, dir, label, placeholder, ref }: {
  value: string; onChange: (md: string) => void; options: WikiOption[]; onWiki: (title: string) => void; /** A link to a note that is not there yet. */ onNew: (title: string) => void; onCard: (md: string) => void;
  dir: "rtl" | "ltr"; label: string; placeholder: string; ref?: Ref<RichHandle>;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null);
  const sent = useRef<string | null>(null);
  const undo = useRef<Snap[]>([]), redo = useRef<Snap[]>([]), typed = useRef(0), composing = useRef(false);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [bubble, setBubble] = useState<{ x: number; y: number; href?: string } | null>(null);
  const [menu, setMenu] = useState<{ kind: "slash" | "wiki"; q: string; x: number; y: number } | null>(null);
  const [hot, setHot] = useState(0), shut = useRef("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const kept = useRef<number[][] | null>(null);
  const [blank, setBlank] = useState(true);

  /* ---------- where the caret is ---------- */
  const range = () => { const s = getSelection(); if (!s?.rangeCount || !root.current) return null; const r = s.getRangeAt(0); return root.current.contains(r.commonAncestorContainer) ? r : null; };
  const leafOf = (n: Node | null): HTMLElement | null => { const e = (n?.nodeType === 1 ? (n as Element) : n?.parentElement)?.closest<HTMLElement>(LEAF) ?? null; return e && root.current?.contains(e) ? e : null; };
  const caret = (n: Node, at = 0) => { const s = getSelection(), r = document.createRange(); r.setStart(n, at); r.collapse(true); s?.removeAllRanges(); s?.addRange(r); };
  const caretStart = (e: Element) => { const first = e.firstChild; if (first?.nodeType === 3) caret(first, 0); else caret(e, 0); };
  const caretEnd = (e: Element) => {
    const last = e.lastChild;
    if (last?.nodeType === 3) { const x = last as Text; caret(x, e.tagName === "PRE" && x.data.endsWith("\n") ? x.length - 1 : x.length); }
    else caret(e, last?.nodeName === "BR" ? e.childNodes.length - 1 : e.childNodes.length);
  };
  const edge = (leaf: Element, end: boolean) => {
    const r = range(); if (!r) return false;
    const x = document.createRange(); x.selectNodeContents(leaf);
    if (end) x.setStart(r.endContainer, r.endOffset); else x.setEnd(r.startContainer, r.startOffset);
    const f = x.cloneContents(), text = (f.textContent ?? "").replace(/\u200b/g, "");
    return (leaf.tagName === "PRE" && end ? !text.replace(/\n$/, "") : !text) && !f.querySelector("[data-tex],[data-wiki]") && f.querySelectorAll("br").length <= (end ? 1 : 0);
  };
  const path = (n: Node, o: number) => { const p = [o]; for (let x: Node = n; x !== root.current && x.parentNode; x = x.parentNode) p.unshift([...x.parentNode.childNodes].indexOf(x as ChildNode)); return p; };
  const selPath = () => { const r = range(); return r && [path(r.startContainer, r.startOffset), path(r.endContainer, r.endOffset)]; };
  const restore = (sel: number[][] | null) => {
    if (!sel || !root.current) return;
    const find = (p: number[]): [Node, number] => { let n: Node = root.current!; for (const i of p.slice(0, -1)) { const c = n.childNodes[i]; if (!c) break; n = c; } return [n, Math.min(p[p.length - 1], n.nodeType === 3 ? (n as Text).length : n.childNodes.length)]; };
    const r = document.createRange(), s = getSelection(); r.setStart(...find(sel[0])); r.setEnd(...find(sel[1])); s?.removeAllRanges(); s?.addRange(r);
  };

  /* ---------- keeping the page in shape ---------- */
  const paint = useCallback((box: Element) => {
    const list = [...box.querySelectorAll<HTMLElement>("[data-tex]")].filter((x) => x.dataset.shown !== x.dataset.tex);
    if (!list.length) return;
    void loadKatex().then((k) => { for (const x of list) { const tex = x.dataset.tex!;
      try { x.innerHTML = k.renderToString(tex, { displayMode: x.dataset.block !== undefined, throwOnError: false, trust: false, strict: "ignore", maxSize: 20, maxExpand: 300, output: "htmlAndMathml" }); x.dataset.shown = tex; } catch { /* the source stays */ } } }).catch(() => {});
  }, []);
  const tidy = useCallback(() => {
    const box = root.current; if (!box) return;
    // Loose text or a foreign block (some keyboards make them) becomes a paragraph.
    for (const n of [...box.childNodes]) {
      if (n.nodeType === 1 && /^(P|H[1-4]|UL|PRE|TABLE|BLOCKQUOTE|HR)$/.test(n.nodeName)) continue;
      if (n.nodeType === 1 && (n as HTMLElement).dataset.block !== undefined) continue;
      const r = range(), at = r && n.contains(r.startContainer) ? ([r.startContainer, r.startOffset] as const) : null;
      if (n.nodeType === 3 && !(n as Text).data.trim() && !at) { n.remove(); continue; }
      const p = el("p"); n.replaceWith(p);
      if (n.nodeName === "DIV") p.append(...n.childNodes); else if (n.nodeName !== "BR") p.append(n);
      if (at && box.contains(at[0])) caret(...at);
    }
    box.querySelectorAll("ul,blockquote").forEach((x) => { if (!x.children.length) x.remove(); });
    box.querySelectorAll("[style]").forEach((x) => { if (!x.closest("[data-tex]")) x.removeAttribute("style"); });
    const last = box.lastElementChild;
    if (!last || last.tagName !== "P" && !/^(H[1-4]|UL)$/.test(last.tagName)) box.append(el("p")); // always somewhere to go on writing
    for (const leaf of box.querySelectorAll<HTMLElement>(LEAF)) {
      if (leaf.tagName === "PRE") { if (!leaf.lastChild) leaf.append(document.createTextNode("\n")); continue; }
      if (!leaf.textContent && !leaf.querySelector("br,[data-tex],[data-wiki]")) leaf.append(el("br")); // a line needs something to stand on
      const end = leaf.lastChild as HTMLElement; // a place for the caret after something that is one piece
      if (end.nodeType === 1 && (end.dataset.tex !== undefined || end.dataset.wiki !== undefined || end.tagName === "CODE")) leaf.append(document.createTextNode(ZW));
      if (leaf.firstChild!.nodeType === 1 && (leaf.firstChild as HTMLElement).isContentEditable === false) leaf.prepend(document.createTextNode(ZW));
      // The direction of each paragraph is its first letter outside code and formulas; with none yet, the note's own.
      const own = [...leaf.childNodes].filter((n) => !(n as Element).matches?.("[data-tex],code")).map((n) => n.textContent).join(""), he = strong(own), en = latin(own);
      const d = he === en ? dir : he < en ? "rtl" : "ltr"; if (leaf.dir !== d) leaf.dir = d;
      leaf.toggleAttribute("data-empty", empty(leaf));
    }
    for (const table of box.querySelectorAll("table")) { const x = table.textContent ?? "", he = strong(x), en = latin(x); table.dir = he === en ? dir : he < en ? "rtl" : "ltr"; }
    for (const ul of box.querySelectorAll("ul")) { const n: number[] = []; for (const li of ul.children as unknown as HTMLElement[]) { const d = Number(li.dataset.d) || 0; n.length = Math.min(n.length, d + 1); if (li.dataset.k === "ol") { n[d] = n[d] ? n[d] + 1 : Number(li.dataset.m?.match(/^\d+/)?.[0] ?? 1); li.dataset.n = String(n[d]); } else n[d] = 0; } }
    setBlank(box.children.length === 1 && box.firstElementChild!.tagName === "P" && empty(box));
    paint(box);
  }, [dir, paint]);
  const emit = useCallback(() => { const md = toMd(root.current!).replace(/^\s+$/, ""); if (md !== sent.current) { sent.current = md; onChange(md); } }, [onChange]);

  // The text from outside: the first one, or a change from another tab, the cloud, or an earlier version.
  useLayoutEffect(() => {
    if (value === sent.current || !root.current) return;
    const was = sent.current === null ? null : selPath();
    if (sent.current !== null) undo.current.push(snap());
    sent.current = value; root.current.replaceChildren(...toDom(value)); tidy();
    if (was && document.activeElement === root.current) restore(was);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- undo ---------- */
  const snap = (): Snap => ({ nodes: [...root.current!.childNodes].map((n) => n.cloneNode(true)), sel: selPath() });
  /** Before a change. Letters typed one after another are one step. */
  const mark = (typing = false) => {
    const now = Date.now();
    if (typing && now - typed.current < 900) { typed.current = now; return; }
    undo.current = [...undo.current.slice(-79), snap()]; redo.current = []; typed.current = typing ? now : 0;
  };
  const step = (from: React.RefObject<Snap[]>, to: React.RefObject<Snap[]>) => {
    const s = from.current.pop(); if (!s) return;
    to.current.push(snap()); typed.current = 0;
    root.current!.replaceChildren(...s.nodes); tidy(); root.current!.focus({ preventScroll: true }); restore(s.sel); emit(); look();
  };
  /** One change of ours: remembered, tidied, sent. */
  const act = (f: () => void) => { mark(); f(); tidy(); emit(); look(); };

  /* ---------- changing the shape ---------- */
  const swap = (from: HTMLElement, to: HTMLElement) => { to.append(...from.childNodes); from.replaceWith(to); return to; };
  /** Takes one item out of its list; the items after it stay in a list of their own. */
  const outOfList = (li: HTMLElement, to: HTMLElement) => {
    const ul = li.parentElement!, after = [...ul.children].slice([...ul.children].indexOf(li) + 1);
    to.append(...li.childNodes); li.remove();
    if (after.length) ul.after(to, el("ul", {}, after)); else ul.after(to);
    if (!ul.children.length) ul.remove();
    return to;
  };
  const remember = <T,>(f: () => T): T => { const r = range(), a = r && [r.startContainer, r.startOffset, r.endContainer, r.endOffset] as const; const x = f();
    if (a && root.current!.contains(a[0]) && root.current!.contains(a[2])) { const n = document.createRange(), s = getSelection(); n.setStart(a[0], Math.min(a[1], a[0].nodeType === 3 ? (a[0] as Text).length : a[0].childNodes.length)); n.setEnd(a[2], Math.min(a[3], a[2].nodeType === 3 ? (a[2] as Text).length : a[2].childNodes.length)); s?.removeAllRanges(); s?.addRange(n); } return x; };
  const leaves = () => { const r = range(); if (!r) return []; const one = leafOf(r.startContainer); if (r.collapsed) return one ? [one] : []; const all = [...root.current!.querySelectorAll<HTMLElement>(LEAF)].filter((l) => r.intersectsNode(l)); return all.length > 1 && r.endOffset === 0 && leafOf(r.endContainer) === all[all.length - 1] ? all.slice(0, -1) : all; };
  /** Heading, paragraph or list for the chosen lines; the same one again turns them back into text. */
  function shape(kind: "p" | "h1" | "h2" | "h3" | ItemKind) {
    const list = leaves().filter((l) => !/^(PRE|TD)$/.test(l.tagName) && !l.hasAttribute("data-title")); if (!list.length) return;
    const item = kind === "ul" || kind === "ol" || kind === "todo";
    const is = (l: HTMLElement) => (item ? l.dataset.k === kind : l.tagName === kind.toUpperCase()), off = list.every(is);
    act(() => remember(() => {
      for (const l of list) {
        if (item && !off) {
          if (l.tagName === "LI") { l.dataset.k = kind; delete l.dataset.m; if (kind === "todo") l.dataset.c ??= "0"; else delete l.dataset.c; continue; }
          const li = itemEl(kind, [...l.childNodes]), prev = l.previousElementSibling, next = l.nextElementSibling;
          l.remove();
          if (prev?.tagName === "UL") { prev.append(li); if (next?.tagName === "UL") { prev.append(...next.childNodes); next.remove(); } }
          else if (next?.tagName === "UL") next.prepend(li); else { const ul = el("ul", {}, [li]); if (prev) prev.after(ul); else if (next) next.before(ul); else root.current!.append(ul); }
        } else { const to = el(off || kind === "p" ? "p" : (kind as "h1")); if (l.tagName === "LI") outOfList(l, to); else swap(l, to); }
      }
    }));
  }
  const indent = (by: number) => { const list = leaves().filter((l) => l.tagName === "LI"); if (list.length) act(() => list.forEach((l) => { const prev = l.previousElementSibling as HTMLElement | null, max = prev ? Number(prev.dataset.d) + 1 : 0; l.dataset.d = String(Math.max(0, Math.min(6, by > 0 ? max : 6, Number(l.dataset.d) + by))); })); return list.length > 0; };
  /** Deletes what is chosen, also across blocks, and joins what is left into one. */
  function cut() {
    const r = range(); if (!r || r.collapsed) return;
    const a = leafOf(r.startContainer), b = leafOf(r.endContainer);
    r.deleteContents();
    if (a && b && a !== b && root.current!.contains(b)) {
      if (a.tagName !== "TD" && b.tagName !== "TD" && a.tagName !== "PRE") { const end = document.createTextNode(""); a.append(end); if (b.tagName === "PRE") a.append(document.createTextNode(codeOf(b).replace(/\n/g, " "))); else a.append(...b.childNodes); b.remove(); caret(end, 0); }
      else caretEnd(a);
    }
    if (empty(root.current!) && !root.current!.querySelector("hr,td")) { const p = el("p", {}, [el("br")]); root.current!.replaceChildren(p); caretStart(p); return; } // everything was chosen: a clean page
    // Whole blocks were chosen: the place they were in may be left with no line in it.
    if (!root.current!.children.length) root.current!.append(el("p"));
    if (!leafOf(range()?.startContainer ?? null)) { const near = (a && root.current!.contains(a) ? a : b && root.current!.contains(b) ? b : null) ?? root.current!.querySelector<HTMLElement>(LEAF); if (near) caretStart(near); else { const p = el("p"); root.current!.append(p); caretStart(p); } }
  }
  /** What stands after the caret moves into `to`. */
  const tail = (leaf: Element, to: HTMLElement) => { const r = range()!, x = document.createRange(); x.setStart(r.startContainer, r.startOffset); x.setEnd(leaf, leaf.childNodes.length); const f = x.extractContents(); f.querySelectorAll("strong,em,u,mark,code,a").forEach((e) => { if (empty(e)) e.remove(); }); to.append(f); return to; };
  /** Next to a block: after its list, table or box child. */
  const outer = (leaf: HTMLElement) => (leaf.tagName === "LI" ? leaf.parentElement! : leaf.tagName === "TD" ? leaf.closest("table")! : leaf);

  function enter() {
    const r = range(); if (!r) return;
    if (!r.collapsed) cut();
    let leaf = leafOf(range()?.startContainer ?? null);
    if (!leaf) { const p = el("p"); root.current!.append(p); caretStart(p); leaf = p; }
    if (leaf.tagName === "PRE") {
      if (edge(leaf, true) && codeOf(leaf).endsWith("\n")) { const p = el("p"); leaf.textContent = `${codeOf(leaf).replace(/\n+$/, "")}\n`; leaf.after(p); caretStart(p); return; } // Enter on an empty last line leaves the block
      insertText("\n"); return;
    }
    if (leaf.tagName === "TD") {
      const tr = leaf.parentElement as HTMLTableRowElement, i = leaf instanceof HTMLTableCellElement ? leaf.cellIndex : 0; let next = tr.nextElementSibling as HTMLTableRowElement | null;
      if (!next) { next = el("tr", {}, [...tr.cells].map(() => el("td", {}, [el("br")]))); tr.after(next); }
      caretStart(next.cells[i]); return;
    }
    if (leaf.tagName === "LI") {
      if (empty(leaf)) { if (Number(leaf.dataset.d)) leaf.dataset.d = String(Number(leaf.dataset.d) - 1); else caretStart(outOfList(leaf, el("p"))); return; }
      const li = tail(leaf, itemEl(leaf.dataset.k as ItemKind, [], Number(leaf.dataset.d), false, leaf.dataset.k === "ol" ? undefined : leaf.dataset.m)); leaf.after(li); fill(li); fill(leaf); caretStart(li); return;
    }
    const box = leaf.parentElement!;
    if (box.tagName === "BLOCKQUOTE" && !leaf.hasAttribute("data-title") && empty(leaf) && !leaf.nextElementSibling && box.children.length > 1) { leaf.remove(); const p = el("p"); box.after(p); fill(p); caretStart(p); return; }
    const said = (leaf.textContent ?? "").replace(/\u200b/g, "").trim();
    if (leaf.tagName === "P" && edge(leaf, true)) {
      const fence = said.match(/^```([\w+#.-]{0,20})$/);
      if (fence) { const pre = preEl("", fence[1]); leaf.replaceWith(pre); caretStart(pre); return; }
      if (/^(---|\*\*\*)$/.test(said)) { const p = el("p"); leaf.replaceWith(el("hr"), p); fill(p); caretStart(p); return; }
    }
    if (/^H/.test(leaf.tagName) && edge(leaf, false) && !empty(leaf)) { const p = el("p"); leaf.before(p); fill(p); return; }
    const p = tail(leaf, el("p")); leaf.after(p); fill(p); fill(leaf); caretStart(p);
  }
  const fill = (e: Element) => { if (empty(e)) e.replaceChildren(el("br")); };
  /** Backspace at the start of a line. Returns false to leave it to the browser. */
  function joinBack(leaf: HTMLElement): boolean {
    if (leaf.tagName === "TD") return true;
    if (leaf.tagName === "PRE") { if (codeOf(leaf)) return true; const p = el("p"); leaf.replaceWith(p); fill(p); caretStart(p); return true; }
    if (leaf.tagName === "LI") { if (Number(leaf.dataset.d)) { leaf.dataset.d = String(Number(leaf.dataset.d) - 1); return true; } remember(() => outOfList(leaf, el("p"))); return true; }
    if (/^H/.test(leaf.tagName)) { remember(() => swap(leaf, el("p"))); return true; }
    const box = leaf.parentElement!;
    if (box.tagName === "BLOCKQUOTE" && !leaf.previousElementSibling) { remember(() => { leaf.removeAttribute("data-title"); box.replaceWith(...box.childNodes); }); return true; }
    const prev = leaf.previousElementSibling as HTMLElement | null; if (!prev) return true;
    if (prev.tagName === "HR" || prev.dataset.block !== undefined) { prev.remove(); return true; }
    const into = prev.matches(LEAF) ? prev : [...prev.querySelectorAll<HTMLElement>(LEAF)].at(-1);
    if (!into) return true;
    if (empty(leaf)) { leaf.remove(); caretEnd(into); return true; }
    if (into.tagName === "PRE" || into.tagName === "TD") { caretEnd(into); return true; }
    merge(into, leaf); return true;
  }
  const merge = (a: HTMLElement, b: HTMLElement) => { if (a.lastChild?.nodeName === "BR") a.lastChild.remove(); const at = document.createTextNode(""); a.append(at, ...b.childNodes); const ul = b.parentElement; b.remove(); if (ul && !ul.children.length && ul !== root.current) ul.remove(); caret(at, 0); };
  function joinNext(leaf: HTMLElement) {
    const all = [...root.current!.querySelectorAll<HTMLElement>(LEAF)], next = all[all.indexOf(leaf) + 1], out = outer(leaf).nextElementSibling as HTMLElement | null;
    if (leaf.tagName !== "LI" && (out?.tagName === "HR" || out?.dataset.block !== undefined)) { out!.remove(); return; }
    if (next && !/^(PRE|TD)$/.test(next.tagName) && !/^(PRE|TD)$/.test(leaf.tagName)) remember(() => merge(leaf, next));
  }

  /* ---------- putting things in ---------- */
  function insertText(s: string) { const r = range(); if (!r) return; r.deleteContents(); const n = document.createTextNode(s); r.insertNode(n); caret(n, s.length); n.parentElement?.normalize(); const x = range(); if (x) caret(x.startContainer, x.startOffset); }
  function insertInline(nodes: Node[]) { cut(); const r = range(); if (!r || !nodes.length) return; const leaf = leafOf(r.startContainer); if (leaf?.lastChild?.nodeName === "BR" && empty(leaf)) { leaf.replaceChildren(); caret(leaf, 0); } const at = document.createTextNode(ZW), x = range()!; for (const n of [...nodes, at].reverse()) x.insertNode(n); caret(at, 1); }
  /** Blocks after the caret's block (or in place of an empty one). The caret goes to `to`, or the end of the last one. */
  function insertBlocks(nodes: HTMLElement[], to?: Element | null) {
    cut(); const leaf = leafOf(range()?.startContainer ?? null);
    if (!leaf) root.current!.append(...nodes);
    else if (leaf.tagName === "P" && !leaf.hasAttribute("data-title")) { if (empty(leaf)) leaf.replaceWith(...nodes); else { const rest = tail(leaf, el("p")); leaf.after(...nodes, ...(empty(rest) ? [] : [rest])); if (empty(leaf)) leaf.remove(); } }
    else outer(leaf).after(...nodes);
    const last = nodes[nodes.length - 1], spot = to ?? (last.matches(LEAF) ? last : [...last.querySelectorAll(LEAF)].at(-1));
    if (spot) caretEnd(spot); else { let next = last.nextElementSibling; if (!next?.matches(LEAF)) { next = el("p"); last.after(next); } fill(next); caretStart(next); }
  }
  function insertMd(md: string) {
    const leaf = leafOf(range()?.startContainer ?? null);
    if (leaf?.tagName === "PRE") { insertText(md); return; }
    const nodes = toDom(md);
    if (!nodes.length) return;
    if (nodes.length === 1 && nodes[0].tagName === "P") insertInline([...nodes[0].childNodes]);
    else if (leaf?.tagName === "TD") insertInline(inlineDom(md.replace(/\s*\n\s*/g, " ")));
    else if (leaf?.tagName === "LI" && nodes.length === 1 && nodes[0].tagName === "UL") { cut(); const items = [...nodes[0].children]; leaf.after(...items); if (empty(leaf)) leaf.remove(); caretEnd(items[items.length - 1]); }
    else insertBlocks(nodes);
  }
  function toggleMark(tag: Mark) {
    const r = range(); if (!r) return;
    const TWIN: Record<string, string> = { strong: "strong,b", em: "em,i", u: "u", mark: "mark", code: "code" };
    const holder = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest<HTMLElement>(TWIN[tag]) ?? null;
    const at = holder(r.startContainer), whole = at && root.current!.contains(at) ? at : null;
    if (r.collapsed) {
      const leaf = leafOf(r.startContainer); if (!leaf || leaf.tagName === "PRE") return;
      act(() => { const z = document.createTextNode(ZW); if (whole) { whole.after(z); caret(z, 1); } else { if (leaf.lastChild?.nodeName === "BR" && empty(leaf)) { leaf.replaceChildren(); caret(leaf, 0); } const e = el(tag, tag === "code" ? { dir: "ltr" } : {}, [z]); range()!.insertNode(e); caret(z, 1); } });
      return;
    }
    act(() => {
      if (whole && whole.contains(r.endContainer)) { remember(() => whole.replaceWith(...whole.childNodes)); return; }
      const parts: Element[] = [], list = leaves().filter((l) => l.tagName !== "PRE"), s: [Node, number] = [r.startContainer, r.startOffset], e: [Node, number] = [r.endContainer, r.endOffset];
      for (const l of list) {
        const x = document.createRange(); x.selectNodeContents(l);
        if (l.contains(s[0])) x.setStart(...s); if (l.contains(e[0])) x.setEnd(...e);
        const f = x.extractContents(); f.querySelectorAll(TWIN[tag]).forEach((y) => y.replaceWith(...y.childNodes));
        const n = el(tag, tag === "code" ? { dir: "ltr" } : {});
        if (tag === "code") n.textContent = inlineMd(f).replace(/[`*\n]/g, ""); else n.append(f);
        if (n.childNodes.length) { x.insertNode(n); parts.push(n); }
      }
      l2: for (const x of [...root.current!.querySelectorAll("strong,em,u,mark,code")]) { if (parts.includes(x)) continue l2; if (!x.childNodes.length || (x.textContent === "" && !x.querySelector("[data-tex]"))) x.remove(); }
      if (parts.length) { const n = document.createRange(), q = getSelection(); n.setStart(parts[0], 0); n.setEnd(parts.at(-1)!, parts.at(-1)!.childNodes.length); q?.removeAllRanges(); q?.addRange(n); }
    });
  }
  const chosenMd = () => { const r = range(); if (!r) return ""; if (r.collapsed) { const l = leafOf(r.startContainer); return l ? (l.tagName === "PRE" ? toMd(el("div", {}, [l.cloneNode(true)])) : inlineMd(l).trim()) : ""; }
    const f = r.cloneContents(), box = el("div"); const blocks = [...f.children].some((x) => /^(P|H[1-4]|UL|PRE|TABLE|BLOCKQUOTE|LI)$/.test(x.tagName));
    if (!blocks) return inlineMd(f).trim(); if (f.firstElementChild?.tagName === "LI") box.append(el("ul", {}, [f])); else box.append(f); return toMd(box).trim(); };
  function openAsk(a: Ask) { kept.current = selPath(); setMenu(null); setBubble(null); setAsk(a); }
  function closeAsk(f?: () => void) { setAsk(null); requestAnimationFrame(() => { root.current?.focus({ preventScroll: true }); restore(kept.current); if (f) act(f); }); }
  const askMath = (block: boolean) => { const r = range(); openAsk({ kind: "math", block, tex: r && !r.collapsed ? inlineMd(r.cloneContents()).replace(/\$/g, "").trim() : "", at: null }); };
  const askLink = () => { const r = range(), a = r && (r.startContainer.parentElement?.closest("a[href]") as HTMLElement | null); openAsk({ kind: "link", href: a?.getAttribute("href") ?? "" }); };

  type Cmd = { k: string; icon: IconName | null; text?: string; words: string; run: () => void };
  const box = (m: string, title: string) => { const p = el("p", {}, [el("br")]), b = boxEl(m, title, [p]); insertBlocks([b], p); };
  const code = () => { const pre = preEl(""); insertBlocks([pre], pre); };
  const table = () => { const x = tableEl([["", "", ""], ["", "", ""], ["", "", ""]]); insertBlocks([x], x.querySelector("td")); };
  const INSERT: Cmd[] = [
    { k: "h1", icon: null, text: "H1", words: "heading title כותרת", run: () => shape("h1") }, { k: "h2", icon: null, text: "H2", words: "heading title כותרת", run: () => shape("h2") }, { k: "h3", icon: null, text: "H3", words: "heading title כותרת", run: () => shape("h3") },
    { k: "check", icon: "checkSquare", words: "todo task checklist משימות סימון", run: () => shape("todo") }, { k: "bullets", icon: "menu", words: "bullet list רשימה", run: () => shape("ul") }, { k: "numbers", icon: "rows", words: "numbered ordered list רשימה מספרים", run: () => shape("ol") },
    { k: "callout", icon: "bulb", words: "callout note box הדגשה תיבה חשוב", run: () => act(() => box("[!note]", t("notes.calloutTitle"))) }, { k: "toggle", icon: "chevron", words: "toggle fold מתקפל", run: () => act(() => box("[!toggle]-", t("notes.toggleTitle"))) },
    { k: "mathBlock", icon: null, text: "∑", words: "math formula equation latex נוסחה", run: () => askMath(true) }, { k: "block", icon: "code", words: "code קוד", run: () => act(code) },
    { k: "table", icon: "grid", words: "table טבלה", run: () => act(table) }, { k: "divider", icon: null, text: "—", words: "divider line hr קו מפריד", run: () => act(() => insertBlocks([el("hr")])) },
  ];

  /* ---------- the two menus: "/" and "[[" ---------- */
  const before = () => { const r = range(); if (!r?.collapsed) return null; const leaf = leafOf(r.startContainer); if (!leaf || leaf.tagName === "PRE" || r.startContainer.parentElement?.closest("code")) return null; const x = document.createRange(); x.selectNodeContents(leaf); x.setEnd(r.startContainer, r.startOffset); return { leaf, text: x.toString().replace(/\u200b/g, "").replace(/\u00a0/g, " ") }; };
  const spot = (at: Range) => { const r = at.cloneRange(); if (r.collapsed && r.startContainer.nodeType === 3 && r.startOffset) r.setStart(r.startContainer, r.startOffset - 1); let b = r.getBoundingClientRect(); if (!b.height) b = (leafOf(r.startContainer) ?? root.current!).getBoundingClientRect(); const w = wrap.current!.getBoundingClientRect(); return { left: b.left - w.left, right: b.right - w.left, mid: (b.left + b.right) / 2 - w.left, top: b.top - w.top, bottom: b.bottom - w.top, w: w.width }; };
  function look() {
    const r = range(); if (!r) { setBubble(null); setMenu(null); return; }
    const now = new Set<string>(); const from = r.startContainer.nodeType === 1 ? (r.startContainer as Element) : r.startContainer.parentElement;
    for (let e = from; e && e !== root.current; e = e.parentElement) { now.add(({ B: "strong", I: "em" } as Record<string, string>)[e.tagName] ?? e.tagName.toLowerCase()); if (e.tagName === "LI") now.add((e as HTMLElement).dataset.k!); }
    setOn((o) => (o.size === now.size && [...now].every((x) => o.has(x)) ? o : now));
    const a = r.collapsed ? from?.closest("a[href]") : null, inPre = now.has("pre");
    if ((!r.collapsed && !inPre && r.toString().replace(/\u200b/g, "").trim()) || a) { const s = spot(r); setBubble({ x: s.mid, y: s.top, href: a?.getAttribute("href") ?? undefined }); } else setBubble(null);
    const b = before(), slash = b?.leaf.tagName === "P" && !b.leaf.hasAttribute("data-title") ? b.text.match(/^\/([^\s/]{0,20})$/) : null, wiki = b ? wikiQuery(b.text, b.text.length) : null;
    const key = slash ? `/${slash[1]}` : wiki !== null ? `[[${wiki}` : "";
    if (!key) shut.current = "";
    if (key && !(shut.current && key.startsWith(shut.current))) { const s = spot(r); setMenu({ kind: slash ? "slash" : "wiki", q: slash ? slash[1] : wiki!, x: s.left, y: s.bottom }); } else setMenu(null);
  }
  const items = useMemo(() => {
    if (!menu) return [];
    const q = normalize(menu.q);
    if (menu.kind === "slash") return INSERT.filter((x) => !q || normalize(`${t(`notes.tool.${x.k}`)} ${x.words}`).includes(q)).map((x) => ({ id: x.k, label: t(`notes.tool.${x.k}`), icon: x.icon, text: x.text, hint: "", run: () => { act(() => { const b = before(); if (b) { b.leaf.replaceChildren(el("br")); caret(b.leaf, 0); } }); x.run(); } }));
    const hits = options.filter((o) => normalize(o.title).includes(q)).slice(0, 7), fresh = menu.q.trim() && !options.some((o) => normalize(o.title) === q);
    return [...hits.map((o) => ({ id: o.id, label: o.title, icon: "file" as IconName | null, text: undefined as string | undefined, hint: o.where ?? "", run: () => link(o.title) })),
      ...(fresh ? [{ id: "new", label: t("notes.newLink", { title: menu.q.trim() }), icon: "plus" as IconName | null, text: undefined, hint: "", run: () => { const x = menu.q.trim(); link(x); onNew(x); } }] : [])];
  }, [menu, options, t]); // eslint-disable-line react-hooks/exhaustive-deps
  // An existing note is chosen from the start; making a new one takes an arrow or a tap, so "[[1, 2" stays text.
  useEffect(() => { setHot(menu?.kind === "wiki" && items[0]?.id === "new" ? -1 : 0); }, [menu?.kind, menu?.q, items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { wrap.current?.querySelector(`#rt-opt-${hot}`)?.scrollIntoView({ block: "nearest" }); }, [hot]);
  /** Deletes `n` letters before the caret (they may be spread over several text pieces). */
  function eat(n: number) { const r = range()!, leaf = leafOf(r.startContainer)!, x = document.createRange(); const w = document.createTreeWalker(leaf, NodeFilter.SHOW_TEXT), all: Text[] = []; while (w.nextNode()) { const y = w.currentNode as Text; if (y === r.startContainer || y.compareDocumentPosition(r.startContainer) & 4) all.push(y); if (y === r.startContainer) break; }
    x.setEnd(r.startContainer, r.startOffset); let left = n; for (const y of all.reverse()) { const end = y === r.startContainer ? r.startOffset : y.length; for (let i = end - 1; i >= 0; i--) if (y.data[i] !== ZW && --left === 0) { x.setStart(y, i); x.deleteContents(); caret(x.startContainer, x.startOffset); return; } } }
  function link(title: string) { act(() => { eat((menu?.q.length ?? 0) + 2); insertInline([wikiEl(title)]); }); setMenu(null); }

  /* ---------- typing ---------- */
  /** Signs people know from Markdown turn into the real thing as they are closed. */
  function auto(data: string | null) {
    const r = range(); if (!r?.collapsed || r.startContainer.nodeType !== 3 || !data) return;
    const n = r.startContainer as Text, leaf = leafOf(n); if (!leaf || leaf.tagName === "PRE" || n.parentElement!.closest("code")) return;
    const text = n.data.slice(0, r.startOffset);
    if (data === " " && leaf.tagName === "P" && !leaf.hasAttribute("data-title")) {
      const b = before()!.text, h = b.match(/^(#{1,3}) $/), item = /^[-*•] $/.test(b) ? "ul" : /^\d{1,3}[.)] $/.test(b) ? "ol" : /^(?:[-*] )?\[[ xX]?\] $/.test(b) ? "todo" : null;
      if (h || item || b === "> ") { mark(); eat(b.length); fill(leaf); caret(leaf, 0);
        if (h) shape(`h${h[1].length}` as "h1"); else if (item) { shape(item as ItemKind); if (item === "ol") { const li = leafOf(range()!.startContainer)!; li.dataset.m = b.trim(); } } else { const q = boxEl("", null, []); leaf.replaceWith(q); q.append(leaf); caretStart(leaf); }
        return; }
    }
    if (data === " " && leaf.tagName === "LI" && leaf.dataset.k === "ul" && /^\[[ xX]?\] $/.test(before()!.text)) { const done = /x/i.test(before()!.text); mark(); eat(before()!.text.length); leaf.dataset.k = "todo"; leaf.dataset.c = done ? "1" : "0"; fill(leaf); caret(leaf, 0); return; }
    // `$5$` waits for what comes after it, as in reading: a digit right after the sign means money.
    const re = new RegExp(`(?:${INLINE.source})$`), m = /[*_`$=\])>\s.,:;!?]/.test(data.slice(-1)) ? (/[\s.,:;!?]$/.test(data) ? text.slice(0, -1).match(/\$[^\s$](?:[^$\n]*[^\s$])?\$$/) : text.match(re)) : null;
    if (!m || /\$$/.test(data) || /^\[\d+\]$/.test(m[0]) || m[0].startsWith("\\") || (m[0].startsWith("*") && !m[0].startsWith("**") && text[m.index! - 1] === "*") || (m[0].startsWith("__") && /\w/.test(text[m.index! - 1] ?? ""))) return;
    const nodes = inlineDom(m[0]); if (nodes.length !== 1 || nodes[0].nodeType === 3) return;
    mark(); const x = document.createRange(), rest = /[\s.,:;!?]$/.test(data) ? data.slice(-1) : ""; x.setStart(n, m.index!); x.setEnd(n, m.index! + m[0].length); x.deleteContents(); x.insertNode(nodes[0]);
    const z = nodes[0].nextSibling; if (rest && z?.nodeType === 3) caret(z, 1); else { const y = document.createTextNode(ZW); (nodes[0] as Element).after(y); caret(y, 1); }
  }
  const handlers = useRef<{ before: (e: InputEvent) => void; input: (e: Event) => void; sel: () => void }>(null!);
  handlers.current = {
    before: (e) => {
      const kind = e.inputType, r = range(); if (!r || composing.current && kind !== "insertParagraph") return;
      const no = (f: () => void) => { e.preventDefault(); act(f); };
      const leaf = leafOf(r.startContainer), across = !r.collapsed && (leafOf(r.endContainer) !== leaf || !leaf);
      if (kind === "historyUndo") { e.preventDefault(); step(undo, redo); return; }
      if (kind === "historyRedo") { e.preventDefault(); step(redo, undo); return; }
      const MARKS: Record<string, Mark> = { formatBold: "strong", formatItalic: "em", formatUnderline: "u" };
      if (MARKS[kind]) { e.preventDefault(); toggleMark(MARKS[kind]); return; }
      if (kind.startsWith("format")) { e.preventDefault(); return; }
      if (kind === "insertParagraph" || (kind === "insertLineBreak" && leaf && /^(LI|H\d|PRE|TD)$/.test(leaf.tagName))) { no(enter); return; }
      if (kind === "insertLineBreak") { no(() => { cut(); const b = el("br"), x = range()!; x.insertNode(b); if (!b.nextSibling || edge(leafOf(b)!, true)) b.after(el("br")); const p = b.parentNode!; caret(p, [...p.childNodes].indexOf(b) + 1); }); return; }
      if (kind === "insertFromPaste" || kind === "insertFromDrop") { e.preventDefault(); return; } // done in paste / drop
      if (kind.startsWith("delete")) {
        if (across) { no(cut); return; }
        if (r.collapsed && leaf && kind.endsWith("Backward") && edge(leaf, false)) { no(() => void joinBack(leaf)); return; }
        if (r.collapsed && leaf && kind.endsWith("Forward") && edge(leaf, true)) { no(() => joinNext(leaf)); return; }
        mark(true); return;
      }
      if (across && (kind === "insertText" || kind === "insertReplacementText")) { const s = e.data ?? ""; no(() => { cut(); insertText(s); }); return; }
      mark(true);
    },
    // Android keyboards build every word this way: it is saved and offered in the menus as it grows, only the page itself is left alone.
    input: (e) => { if (composing.current) { setBlank(false); emit(); look(); return; } auto((e as InputEvent).inputType === "insertText" ? (e as InputEvent).data : null); tidy(); emit(); look(); },
    sel: () => { if (document.activeElement === root.current) look(); },
  };
  useEffect(() => {
    const box = root.current!, b = (e: Event) => handlers.current.before(e as InputEvent), i = (e: Event) => handlers.current.input(e), s = () => handlers.current.sel();
    box.addEventListener("beforeinput", b); box.addEventListener("input", i); document.addEventListener("selectionchange", s);
    return () => { box.removeEventListener("beforeinput", b); box.removeEventListener("input", i); document.removeEventListener("selectionchange", s); };
  }, []);
  function onKey(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (menu && items.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHot(e.key === "ArrowDown" ? (hot + 1) % items.length : (hot <= 0 ? items.length : hot) - 1); return; }
      if (items[hot] && (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey))) { e.preventDefault(); items[hot].run(); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut.current = menu.kind === "slash" ? `/${menu.q}` : `[[${menu.q}`; setMenu(null); return; }
    }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, leaf = leafOf(range()?.startContainer ?? null);
    if (mod && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) step(redo, undo); else step(undo, redo); }
    else if (mod && e.code === "KeyY") { e.preventDefault(); step(redo, undo); }
    else if (mod && !e.shiftKey && (e.code === "KeyB" || e.code === "KeyI" || e.code === "KeyU")) { e.preventDefault(); toggleMark(e.code === "KeyB" ? "strong" : e.code === "KeyI" ? "em" : "u"); }
    else if (mod && e.key === "Enter" && leaf) { e.preventDefault(); if (leaf.dataset.k === "todo") act(() => { leaf.dataset.c = leaf.dataset.c === "1" ? "0" : "1"; }); else act(() => { const p = el("p", {}, [el("br")]); (outer(leaf).closest("blockquote") ?? outer(leaf)).after(p); caretStart(p); }); }
    else if (e.key === "Tab" && leaf) {
      if (leaf.tagName === "LI") { e.preventDefault(); indent(e.shiftKey ? -1 : 1); }
      else if (leaf.tagName === "TD") { const all = [...leaf.closest("table")!.querySelectorAll("td")], next = all[all.indexOf(leaf as HTMLTableCellElement) + (e.shiftKey ? -1 : 1)]; if (next) { e.preventDefault(); caretEnd(next); } else if (!e.shiftKey) { e.preventDefault(); act(() => { caretStart(leaf.parentElement!.firstElementChild!); enter(); }); } }
      else if (leaf.tagName === "PRE" && !e.shiftKey) { e.preventDefault(); act(() => insertText("  ")); }
    }
  }
  function onPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html"), text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n"), leaf = leafOf(range()?.startContainer ?? null), r = range();
    if (leaf?.tagName === "PRE") { act(() => { cut(); insertText(text); }); return; }
    if (r && !r.collapsed && leafOf(r.endContainer) === leaf && safeHref(text.trim()) && !/\s/.test(text.trim())) { act(() => setLink(text.trim())); return; }
    const md = html && !/^\s*$/.test(html) ? htmlToMd(html) || text : text;
    if (md) act(() => { cut(); insertMd(md); });
  }
  function onDrop(e: React.DragEvent) {
    if (e.dataTransfer.types.includes("Files")) return; // the screen around takes files
    e.preventDefault(); e.stopPropagation();
    const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
    const p = d.caretPositionFromPoint?.(e.clientX, e.clientY), q = p ? null : d.caretRangeFromPoint?.(e.clientX, e.clientY), text = e.dataTransfer.getData("text/plain");
    act(() => { if (p) caret(p.offsetNode, p.offset); else if (q) caret(q.startContainer, q.startOffset); insertMd(text); });
  }
  function setLink(href: string) {
    const safe = safeHref(/^[a-z]+:/i.test(href) ? href : `https://${href}`), r = range(); if (!r) return;
    const a = r.startContainer.parentElement?.closest("a[href]");
    if (a && (r.collapsed || a.contains(r.endContainer))) { if (safe) { a.setAttribute("href", safe); a.removeAttribute("data-href"); } else remember(() => a.replaceWith(...a.childNodes)); return; }
    if (!safe) return;
    if (r.collapsed) { insertInline([el("a", { href: safe }, [document.createTextNode(safe.replace(/^https?:\/\/|\/$/g, ""))])]); return; }
    if (leafOf(r.startContainer) !== leafOf(r.endContainer)) return;
    const n = el("a", { href: safe }, [r.extractContents()]); r.insertNode(n); caret(n, n.childNodes.length);
  }
  function onClick(e: React.MouseEvent) {
    const at = e.target as HTMLElement, wiki = at.closest<HTMLElement>("[data-wiki]"), math = at.closest<HTMLElement>("[data-tex]"), a = at.closest("a[href]"), li = at.closest<HTMLElement>("li[data-k=todo]");
    if (wiki) { e.preventDefault(); onWiki(wiki.dataset.wiki!); return; }
    if (math) { openAsk({ kind: "math", tex: math.dataset.tex!, block: math.dataset.block !== undefined, at: math }); return; }
    if (a) { e.preventDefault(); if (e.ctrlKey || e.metaKey) open(a.getAttribute("href")!, "_blank", "noopener,noreferrer"); return; }
    if (li && at === li) { const r = li.getBoundingClientRect(), rtl = getComputedStyle(li).direction === "rtl", x = rtl ? r.right - e.clientX : e.clientX - r.left; if (x < 30) { e.preventDefault(); act(() => { li.dataset.c = li.dataset.c === "1" ? "0" : "1"; }); } }
    if (at === root.current) { const last = root.current.lastElementChild; if (last && e.clientY > last.getBoundingClientRect().bottom) { caretEnd(last); look(); } }
  }
  const cells = (what: "row" | "col" | "delRow" | "delCol" | "del") => { const td = leafOf(range()?.startContainer ?? null) as HTMLTableCellElement | null, table = td?.closest("table"); if (!td || !table) return; const tr = td.parentElement as HTMLTableRowElement, i = td.cellIndex, cell = () => el("td", {}, [el("br")]);
    act(() => {
      if (what === "row") { const n = el("tr", {}, [...tr.cells].map(cell)); tr.after(n); caretStart(n.cells[i]); }
      else if (what === "col") { table.querySelectorAll("tr").forEach((x) => x.cells[i]?.after(cell())); caretStart(tr.cells[i + 1]); }
      else if (what === "del" || (what === "delRow" && table.rows.length < 2) || (what === "delCol" && tr.cells.length < 2)) { const p = el("p", {}, [el("br")]); table.replaceWith(p); caretStart(p); }
      else if (what === "delRow") { const next = (tr.nextElementSibling ?? tr.previousElementSibling) as HTMLTableRowElement; tr.remove(); caretStart(next.cells[i]); }
      else { const next = tr.cells[i + 1] ?? tr.cells[i - 1]; table.querySelectorAll("tr").forEach((x) => x.cells[i]?.remove()); caretStart(next); }
    }); };

  useImperativeHandle(ref, () => ({ focus: () => { root.current?.focus(); const last = root.current?.lastElementChild; if (last) caretEnd(last); } }), []);
  /** A press on a button keeps the caret where it is. */
  const hold = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();
  const btn = (k: string, icon: IconName | null, text: string, run: () => void, active?: string) => <button key={k} type="button" onMouseDown={hold} onClick={() => { if (!range()) { root.current?.focus(); const last = root.current?.lastElementChild; if (last) caretEnd(last); } run(); }} title={t(`notes.tool.${k}`)} aria-label={t(`notes.tool.${k}`)} aria-pressed={active ? on.has(active) : undefined} className={`rt-btn rt-${k}`}>{icon ? <AppIcon n={icon} /> : <bdi dir="ltr">{text}</bdi>}</button>;
  const marks = [btn("bold", null, "B", () => toggleMark("strong"), "strong"), btn("italic", null, "I", () => toggleMark("em"), "em"), btn("underline", null, "U", () => toggleMark("u"), "u"), btn("highlight", null, "A", () => toggleMark("mark"), "mark"), btn("code", "code", "", () => toggleMark("code"), "code")];
  const card = () => { const md = chosenMd(); if (md) onCard(md); else toast(t("notes.pickText")); };
  const cardBtn = <button type="button" onMouseDown={hold} onClick={card} className="rt-btn rt-card" title={t("studio.toCard")}><AppIcon n="layers" /> <span>{t("studio.toCard")}</span></button>;

  return (
    <div ref={wrap} className="rt-wrap">
      <div className="rt-bar" role="toolbar" aria-label={t("notes.toolbar")}>
        <div className="rt-scroll">
          {btn("undo", "undo", "", () => step(undo, redo))}{btn("redo", "redo", "", () => step(redo, undo))}<i aria-hidden />
          {marks}<i aria-hidden />
          {btn("h1", null, "H1", () => shape("h1"), "h1")}{btn("h2", null, "H2", () => shape("h2"), "h2")}{btn("h3", null, "H3", () => shape("h3"), "h3")}<i aria-hidden />
          {btn("bullets", "menu", "", () => shape("ul"), "ul")}{btn("numbers", null, "1.", () => shape("ol"), "ol")}{btn("check", "checkSquare", "", () => shape("todo"), "todo")}<i aria-hidden />
          {btn("math", null, "∑", () => askMath(false))}{btn("block", null, "{ }", () => act(code), "pre")}{btn("url", "link", "", askLink, "a")}{btn("callout", "bulb", "", () => act(() => box("[!note]", t("notes.calloutTitle"))), "blockquote")}
          {btn("link", null, "[[ ]]", () => { act(() => { cut(); insertText("[["); }); })}<i aria-hidden />
          {cardBtn}
        </div>
        {on.has("td") && <div className="rt-scroll rt-table" role="group" aria-label={t("notes.tool.table")}>{(["row", "col", "delRow", "delCol", "del"] as const).map((k) => <button key={k} type="button" onMouseDown={hold} onClick={() => cells(k)} className="act">{t(`notes.table.${k}`)}</button>)}</div>}
      </div>
      <div ref={root} className="rt" data-rich contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label} aria-autocomplete="list" aria-controls={menu && items.length ? "rt-options" : undefined} aria-activedescendant={menu && items[hot] ? `rt-opt-${hot}` : undefined} spellCheck
        data-placeholder={blank ? placeholder : undefined} dir={dir} tabIndex={0}
        onKeyDown={onKey} onPaste={onPaste} onDrop={onDrop} onDragStart={(e) => e.preventDefault()} onClick={onClick}
        onCut={(e) => { const r = range(); if (!r || r.collapsed) return; e.preventDefault(); const h = el("div"); h.append(r.cloneContents()); e.clipboardData.setData("text/html", h.innerHTML); e.clipboardData.setData("text/plain", getSelection()!.toString().replace(/\u200b/g, "")); act(cut); }}
        onCompositionStart={() => { mark(); const r = range(); if (r && !r.collapsed && leafOf(r.startContainer) !== leafOf(r.endContainer)) cut(); composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; tidy(); emit(); look(); }}
        onBlur={(e) => { if (!wrap.current?.contains(e.relatedTarget as Node)) { setBubble(null); setMenu(null); } }} />
      {bubble && !menu && !ask && (
        <div className="rt-pop rt-over" dir="ltr" style={{ top: bubble.y - 8, "--x": `${bubble.x}px` } as React.CSSProperties}><div className="rt-bubble" data-link={bubble.href ? "" : undefined} role="toolbar" dir={dir} aria-label={t("notes.selection")}>
          {bubble.href ? <><a href={safeHref(bubble.href) ?? undefined} target="_blank" rel="noopener noreferrer" onMouseDown={hold} className="rt-btn rt-card" ><AppIcon n="external" /> <bdi dir="ltr" className="rt-url">{bubble.href.replace(/^https?:\/\//, "")}</bdi></a>{btn("url", "pencil", "", askLink)}</>
            : <>{marks}{btn("math", null, "∑", () => askMath(false))}{btn("url", "link", "", askLink, "a")}{cardBtn}</>}
        </div></div>
      )}
      {menu && items.length > 0 && (
        <div className="rt-pop" dir="ltr" style={{ top: menu.y + 6, "--x": `${menu.x}px` } as React.CSSProperties}><ul id="rt-options" dir={dir} role="listbox" aria-label={t(menu.kind === "wiki" ? "notes.linkTo" : "notes.insert")} className="rt-menu">
          {items.map((x, i) => <li key={x.id} id={`rt-opt-${i}`} role="option" aria-selected={i === hot} onMouseDown={(e) => { e.preventDefault(); x.run(); }} onMouseMove={() => { if (hot !== i) setHot(i); }}>
            <span aria-hidden className="rt-ico">{x.icon ? <AppIcon n={x.icon} /> : x.text}</span><bdi className="min-w-0 flex-1 truncate">{x.label}</bdi>{x.hint && <small className="truncate">{x.hint}</small>}</li>)}
        </ul></div>
      )}
      {ask?.kind === "math" && <MathAsk ask={ask} onClose={() => closeAsk()} onSave={(tex) => closeAsk(() => {
        if (ask.at) { if (!tex) ask.at.remove(); else { ask.at.dataset.tex = tex; if (ask.at.nextSibling?.nodeType === 3) caret(ask.at.nextSibling, 0); } }
        else if (tex) { if (ask.block) insertBlocks([mathBlockEl(tex)]); else insertInline([mathEl(tex)]); }
      })} />}
      {ask?.kind === "link" && <LinkAsk href={ask.href} onClose={() => closeAsk()} onSave={(h) => closeAsk(() => setLink(h))} />}
    </div>
  );
}

function MathAsk({ ask, onSave, onClose }: { ask: { tex: string; block: boolean; at: HTMLElement | null }; onSave: (tex: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [tex, setTex] = useState(ask.tex);
  const ok = () => { const x = tex.trim().replace(/\$/g, ""); onSave(ask.block ? x : x.replace(/\s*\n\s*/g, " ")); };
  return (
    <Modal title={t(ask.block ? "notes.tool.mathBlock" : "notes.tool.math")} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); ok(); }}>
        <Textarea autoFocus rows={ask.block ? 4 : 2} dir="ltr" value={tex} onChange={(e) => setTex(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && (!ask.block || e.ctrlKey || e.metaKey)) { e.preventDefault(); ok(); } }} aria-label={t("notes.tool.math")} placeholder="\frac{a}{b}" className="font-mono" />
        <div className="min-h-10 overflow-x-auto rounded-xl bg-slate-50 p-3 text-center">{tex.trim() ? <MathTex tex={tex.trim().replace(/\$/g, "")} display={ask.block} /> : <span className="text-sm text-slate-500">{t("notes.mathHint")}</span>}</div>
        <div className="flex gap-2"><Button type="submit" disabled={!tex.trim() && !ask.at}><AppIcon n="check" /> {t("common.save")}</Button>{ask.at && <Button type="button" variant="ghost" onClick={() => onSave("")}><AppIcon n="trash" /> {t("common.delete")}</Button>}</div>
      </form>
    </Modal>
  );
}
function LinkAsk({ href, onSave, onClose }: { href: string; onSave: (h: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState(href);
  return (
    <Modal title={t("notes.tool.url")} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(url.trim()); }}>
        <Input autoFocus dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} aria-label={t("notes.tool.url")} placeholder="https://" />
        <div className="flex gap-2"><Button type="submit" disabled={!url.trim()}><AppIcon n="check" /> {t("common.save")}</Button>{href && <Button type="button" variant="ghost" onClick={() => onSave("")}><AppIcon n="x" /> {t("notes.unlink")}</Button>}</div>
      </form>
    </Modal>
  );
}
