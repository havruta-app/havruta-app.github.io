import { hasCloze, toCards, type ImportedCard } from "./srs";

/** "question ; answer" per line (or a tab, or " - " / " :: " between them), and cloze sentences. Lines that are neither are skipped. */
export function parseBatch(text: string): ImportedCard[] {
  return toCards(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    if (hasCloze(l)) return [{ front: l, back: "" }];
    const m = l.match(/^(.+?)(?:\t+|\s*;\s*|\s+::\s+|\s+[-–—]\s+)(.+)$/);
    return m ? [{ front: m[1].trim(), back: m[2].trim() }] : [];
  })).filter((c) => c.front && c.back).slice(0, 500);
}
