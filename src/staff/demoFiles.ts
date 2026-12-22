/** Sample submitted files for the demo, made in memory: a PDF, code, a picture, a ZIP, a notebook and a Word file. */
import { zipSync, strToU8 } from "fflate";

const store = new Map<string, Uint8Array>();
export function demoBytes(url: string): Uint8Array {
  const b = store.get(url);
  if (!b) throw new Error("NO_SAMPLE");
  return b;
}
const made = new Map<string, { name: string; url: string }>();
const file = (name: string, bytes: Uint8Array) => {
  const old = made.get(name);
  if (old) return old;
  // A plain download type: "open in a new tab" must never run a submitted page.
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  store.set(url, bytes);
  const f = { name, url };
  made.set(name, f);
  return f;
};

/** A small, valid PDF with one page per list of lines (Latin text: the built-in PDF fonts have no Hebrew). */
export function makePdf(pages: string[][]): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, "\\$&");
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  const objs = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`];
  pages.forEach((lines, i) => {
    const body = `BT /F1 13 Tf 20 TL 60 770 Td ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return strToU8(out);
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><rect width="640" height="400" fill="#fbfaf5"/><g fill="none" stroke="#2f4a7a" stroke-width="3"><circle cx="320" cy="70" r="28"/><circle cx="200" cy="190" r="28"/><circle cx="440" cy="190" r="28"/><circle cx="130" cy="310" r="28"/><circle cx="270" cy="310" r="28"/><path d="M300 90 220 170M340 90l80 80M186 215l-42 70M214 215l42 70"/></g><g font-family="sans-serif" font-size="22" text-anchor="middle" fill="#2f4a7a"><text x="320" y="78">8</text><text x="200" y="198">3</text><text x="440" y="198">10</text><text x="130" y="318">1</text><text x="270" y="318">6</text></g></svg>`;

const py = (n: number) => `"""Question 1: sum of an array, with tests."""


def array_sum(a):
    s = 0
    for i in range(len(a)):
        s += a[i]
    return s


def test_sum():
    assert array_sum([]) == 0
    assert array_sum([1, 2, 3]) == 6


if __name__ == "__main__":
    test_sum()
    print("student ${n}: ok")
`;
const cpp = `#include <iostream>
#include <vector>

// Question 2: iterative version, O(n)
int sum(const std::vector<int>& a) {
  int s = 0;
  for (int x : a) s += x;
  return s;
}

int main() {
  std::cout << sum({1, 2, 3}) << std::endl;
}
`;

const notebook = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [
  { cell_type: "markdown", metadata: {}, source: ["# Running time\n", "The loop does $n$ steps, so the total is $O(n)$."] },
  { cell_type: "code", metadata: {}, execution_count: 1, source: ["sizes = [10, 100, 1000]\n", "for n in sizes:\n", "    print(n, sum(range(n)))"], outputs: [{ output_type: "stream", name: "stdout", text: ["10 45\n", "100 4950\n", "1000 499500\n"] }] },
] });

const docx = (he: boolean) => {
  const p = (t: string, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const row = (...c: string[]) => `<w:tr>${c.map((x) => `<w:tc>${p(x)}</w:tc>`).join("")}</w:tr>`;
  const body = he
    ? p("תרגיל בית 2: תשובות", "Heading1") + p("שאלה 1: הלולאה עוברת על כל איבר פעם אחת, ולכן הסיבוכיות לינארית.") + `<w:tbl>${row("n", "צעדים")}${row("10", "10")}${row("100", "100")}</w:tbl>`
    : p("Homework 2: answers", "Heading1") + p("Question 1: the loop visits every item once, so the running time is linear.") + `<w:tbl>${row("n", "steps")}${row("10", "10")}${row("100", "100")}</w:tbl>`;
  return zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(`<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`) });
};

const pdf = (id: number) => makePdf([
  ["Homework 2 - Question 1", "", "Claim: array_sum visits every item exactly once.", "Proof by induction on n.", "Base: for n = 0 the loop does not run and s = 0.", "Step: assume the claim for n - 1 items ..."],
  ["Homework 2 - Question 2", "", "T(n) = T(n - 1) + c, so T(n) = O(n).", "The recursion depth is n, so the memory is O(n) as well.", "", `Submission ${id}`],
]);

/** Files for sample student i: different kinds, so the viewer can be tried without Moodle. */
export function demoFiles(i: number, id: number, code: string, he: boolean): { name: string; url: string }[] {
  const c = file(`hw_${id}.c`, strToU8(code));
  switch (i % 6) {
    case 0: return [file(`hw_${id}.pdf`, pdf(id)), file(`hw_${id}.py`, strToU8(py(id)))];
    case 1: return [file(`hw_${id}.zip`, zipSync({ [`hw_${id}/src/sum.py`]: strToU8(py(id)), [`hw_${id}/src/sum.cpp`]: strToU8(cpp), [`hw_${id}/report.pdf`]: pdf(id), [`hw_${id}/tree.svg`]: strToU8(SVG), [`hw_${id}/README.md`]: strToU8("# Homework 2\n\nRun `python src/sum.py`.\n\n- Q1: `sum.py`\n- Q2: `sum.cpp`\n") }))];
    case 2: return [c, file(`tree_${id}.svg`, strToU8(SVG))];
    case 3: return [file(`hw_${id}.ipynb`, strToU8(notebook)), c];
    case 4: return [file(`hw_${id}.docx`, docx(he))];
    default: return [file(`hw_${id}.cpp`, strToU8(cpp)), file(`hw_${id}.pdf`, pdf(id))];
  }
}
