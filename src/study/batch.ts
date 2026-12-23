import { hasCloze, toCards, type ImportedCard } from "./srs";

/** Lines that would not become a card. */
export const unread = (text: string) => text.split(/\r?\n/).filter((l) => l.trim() && !parseBatch(l).length);

/** "question ; answer" per line (or a tab, or " - " / " :: " between them), and cloze sentences. Lines that are neither are skipped. */
export function parseBatch(text: string): ImportedCard[] {
  return toCards(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    if (hasCloze(l)) return [{ front: l, back: "" }];
    // The clearest separator on the line wins, wherever it is: "B-tree - height ; log n" splits at the semicolon.
    for (const sep of [/\t+/, /\s+::\s+/, /(?<![\w>])::|::(?![\w~])/, /\s*;\s*/, /\s+[-–—]\s+/]) {
      const m = sep.exec(l);
      if (m && m.index > 0) { const back = l.slice(m.index + m[0].length).trim(); if (back) return [{ front: l.slice(0, m.index).trim(), back }]; }
    }
    return [];
  })).filter((c) => c.front && c.back);
}
