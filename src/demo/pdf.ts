/** A tiny three-page PDF for demo mode, so the split study screen works without any real course file. */
const PAGES = [
  ["Data Structures - Lecture 2: AVL trees", "An AVL tree is a binary search tree in which the heights of the two", "subtrees of every node differ by at most one.", "Search, insert and delete all take O(log n) time."],
  ["Rotations", "After an insert, walk up from the new leaf and update the heights.", "The first unbalanced node is fixed with one or two rotations.", "There are four cases: LL, RR, LR and RL."],
  ["Hash tables", "The load factor is the number of keys divided by the table size.", "With chaining, the expected search time is O(1 + load factor)."],
];
export function demoPdf(): Blob {
  const objs: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${PAGES.length} /Kids [${PAGES.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  PAGES.forEach((lines, i) => {
    const text = `BT /F1 20 Tf 60 760 Td (${lines[0]}) Tj /F1 13 Tf ${lines.slice(1).map((l) => `0 -30 Td (${l}) Tj`).join(" ")} ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: "application/pdf" });
}

/** A sample file of the right kind by its name: a PDF, or a line of text. */
export const demoFile = async (name: string, note: string): Promise<Uint8Array> => (/\.pdf$/i.test(name) ? new Uint8Array(await demoPdf().arrayBuffer()) : new TextEncoder().encode(`${note}\n${name}\n`));
