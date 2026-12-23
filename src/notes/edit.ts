/** Text editing for the note editor: what a toolbar button or a key does to the text, as one replacement. */
export interface Edit { from: number; to: number; text: string; /** Selection afterwards. */ a: number; b: number }

/** Puts marks around the selection, or takes them off when they are already there. */
export function wrapEdit(s: string, a: number, b: number, before: string, after = before): Edit {
  const sel = s.slice(a, b), n = before.length, m = after.length;
  // A lone * is italic, ** is bold: do not peel one off the other.
  const lone = !/^\*+$/.test(before) || (s[a - n - 1] !== "*" && s[b + m] !== "*");
  if (lone && s.slice(a - n, a) === before && a >= n && s.slice(b, b + m) === after) return { from: a - n, to: b + m, text: sel, a: a - n, b: b - n };
  if (sel.length >= n + m && sel.startsWith(before) && sel.endsWith(after) && (before !== "*" || !sel.startsWith("**"))) { const x = sel.slice(n, sel.length - m); return { from: a, to: b, text: x, a, b: a + x.length }; }
  return { from: a, to: b, text: before + sel + after, a: a + n, b: b + n };
}

const LEAD = /^(\s*)(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,4}\s+|>\s?)?/;
export type LineKind = "ul" | "check" | "ol" | "h" | "quote";
/** Turns the selected lines into a list, a heading or a quote; the same button again turns them back. */
export function lineEdit(s: string, a: number, b: number, kind: LineKind): Edit {
  const from = s.lastIndexOf("\n", a - 1) + 1, nl = s.indexOf("\n", b), to = nl < 0 ? s.length : nl;
  const lines = s.slice(from, to).split("\n");
  const is = { ul: /^\s*[-*•]\s+(?!\[[ xX]\]\s)/, check: /^\s*[-*•]\s+\[[ xX]\]\s+/, ol: /^\s*\d+[.)]\s+/, h: /^#{1,4}\s+/, quote: /^>\s?/ }[kind];
  const off = lines.every((l) => !l.trim() || is.test(l)) && lines.some((l) => l.trim());
  let n = 0;
  const text = lines.map((l) => {
    if (!l.trim() && lines.length > 1) return l;
    const pad = l.match(LEAD)![1], body = l.replace(LEAD, "");
    if (off) return pad + body;
    return kind === "ol" ? `${pad}${++n}. ${body}` : kind === "ul" ? `${pad}- ${body}` : kind === "check" ? `${pad}- [ ] ${body}` : kind === "h" ? `## ${body}` : `> ${body}`;
  }).join("\n");
  const caret = a === b ? from + text.length - (to - b) : 0;
  return { from, to, text, a: a === b ? Math.max(from, caret) : from, b: a === b ? Math.max(from, caret) : from + text.length };
}

/** Enter inside a list starts the next item; on an empty item it ends the list. */
export function enterEdit(s: string, at: number): Edit | null {
  const from = s.lastIndexOf("\n", at - 1) + 1, line = s.slice(from, at);
  const m = line.match(/^(\s*)([-*•]|(\d+)([.)]))\s+(\[[ xX]\]\s+)?(.*)$/);
  if (!m) return null;
  if (!m[6].trim()) return { from, to: at, text: "", a: from, b: from };
  const text = `\n${m[1]}${m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2]} ${m[5] ? "[ ] " : ""}`;
  return { from: at, to: at, text, a: at + text.length, b: at + text.length };
}

/** A block of its own (code or a formula) at the cursor, around the selection. */
export function blockEdit(s: string, a: number, b: number, fence: string): Edit {
  const pre = a > 0 && s[a - 1] !== "\n" ? "\n" : "", post = b < s.length && s[b] !== "\n" ? "\n" : "", sel = s.slice(a, b);
  const at = a + pre.length + fence.length + 1;
  return { from: a, to: b, text: `${pre}${fence}\n${sel}\n${fence}${post}`, a: at, b: at + sel.length };
}

/** A toggle (its title asks, the inside answers) or a callout, around the selection. The title is left selected. */
export function boxEdit(s: string, a: number, b: number, mark: "[!toggle]-" | "[!note]", title: string): Edit {
  const pre = a > 0 && s[a - 1] !== "\n" ? "\n\n" : "", post = b < s.length && s[b] !== "\n" ? "\n" : "";
  const inside = s.slice(a, b).split("\n").map((l) => `> ${l}`).join("\n"), at = a + pre.length + 2 + mark.length + 1;
  return { from: a, to: b, text: `${pre}> ${mark} ${title}\n${inside}${post}`, a: at, b: at + title.length };
}

/** Applies an edit as if it was typed, so the browser's own undo (Ctrl+Z, shake on a phone) keeps working. */
export function applyEdit(el: HTMLTextAreaElement, e: Edit) {
  el.focus();
  el.setSelectionRange(e.from, e.to);
  let ok = false;
  try { ok = document.execCommand(e.text ? "insertText" : "delete", false, e.text); } catch { /* not supported: below */ }
  if (!ok && e.from !== e.to + e.text.length) { el.setRangeText(e.text, e.from, e.to, "end"); el.dispatchEvent(new Event("input", { bubbles: true })); }
  el.setSelectionRange(e.a, e.b);
}
