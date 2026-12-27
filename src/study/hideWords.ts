import { applyEdit, wrapEdit } from "../notes/edit";

/** Hides the selected words of a field: {{c1::…}}, then c2, c3… */
export function hideWords(el: HTMLTextAreaElement) {
  const n = Math.max(0, ...[...el.value.matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1]))) + 1;
  applyEdit(el, wrapEdit(el.value, el.selectionStart, el.selectionEnd, `{{c${n}::`, "}}"));
}
