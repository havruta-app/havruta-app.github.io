/** Demo flashcards: five decks in different states, with answers from earlier days, so the screens have something real to show. */
import { db } from "../db/db";
import { logOf, review, type ReviewLog } from "../flashcards/fsrs";
import { newCard, studyDay, type Card, type Grade } from "../study/srs";

type Row = [n: number, topic: string, front: string, back: string, /** Grades on past reviews, oldest first. */ grades?: string, more?: Partial<Card>];
const G: Record<string, Grade> = { a: "again", h: "hard", g: "good", e: "easy" };

const HE: Row[] = [
  [1, "עצים", "מה הגובה המקסימלי של עץ AVL עם $n$ צמתים?", "$\\approx 1.44\\log_2 n$, כלומר $O(\\log n)$.", "gg", { difficulty: "medium", source: "הרצאה 4 - עצי AVL.pdf, עמ׳ 1" }],
  [1, "עצים", "מהו **גורם האיזון** (balance factor) של צומת בעץ AVL, ואילו ערכים מותרים?", "גובה תת-העץ השמאלי פחות גובה תת-העץ הימני.\n\nמותר רק $-1, 0, 1$.", "g"],
  [1, "ערמות", "סיבוכיות בניית ערמה מ-$n$ איברים", "$O(n)$, ולא $O(n\\log n)$: רוב הצמתים קרובים לעלים ויורדים מעט.", "ge", { difficulty: "easy" }],
  [1, "ערמות", "באיזה אינדקס נמצא האב של צומת `i` בערמה שמתחילה ב-0?", "```python\nparent = (i - 1) // 2\n```", "ah", { marked: true }],
  [1, "גרפים", "למה אלגוריתם דייקסטרה לא עובד עם משקלים שליליים?", "ברגע שקודקוד יוצא מהתור המרחק שלו נחשב **סופי**. קשת שלילית יכולה לקצר אותו אחר כך, והוא כבר לא ייבדק שוב.", "h", { difficulty: "hard", marked: true, sourceNoteId: "demo-note-1" }],
  [1, "גרפים", "סיבוכיות BFS בייצוג של רשימות שכנות היא […]", "סיבוכיות BFS בייצוג של רשימות שכנות היא **$O(V+E)$**", "", { sourceNoteId: "demo-note-2" }],
  [1, "גיבוב", "מהו **load factor** בטבלת גיבוב?", "$\\alpha = \\dfrac{n}{m}$: מספר האיברים חלקי מספר התאים.", ""],
  [1, "רקורסיה", "פתרו לפי משפט המאסטר: $T(n)=2T(n/2)+n$", "$\\Theta(n\\log n)$, כי $f(n)=\\Theta(n^{\\log_2 2})$.", "gg", { sourceNoteId: "demo-note-3" }],
  [2, "התמרת פורייה", "מהי התמרת פורייה של $\\delta(t)$?", "$1$ לכל תדר.", "ge", { difficulty: "easy" }],
  [2, "מערכות LTI", "מתי מערכת LTI היא **יציבה BIBO**?", "כשתגובת ההלם אינטגרבילית בהחלט:\n\n$$\\int_{-\\infty}^{\\infty}|h(t)|\\,dt<\\infty$$", "g"],
  [2, "דגימה", "מה אומר משפט הדגימה של Nyquist?", "אות שחסום לתדר $f_{max}$ משוחזר במדויק אם $f_s > 2f_{max}$.", "gge"],
  [2, "דגימה", "מהו aliasing?", "תדרים שונים נראים זהים אחרי דגימה איטית מדי.", ""],
  [3, "נגזרות חלקיות", "מה הכיוון של $\\nabla f$ בנקודה?", "כיוון העלייה התלולה ביותר, בניצב לקו הגובה.", "gge"],
  [3, "אינטגרלים", "מהו היעקוביאן במעבר לקואורדינטות פולריות?", "$|J| = r$, ולכן $dx\\,dy = r\\,dr\\,d\\theta$.", "gg"],
  [5, "Python", "מה ידפיס הקוד?\n\n```python\na = [1, 2]\nb = a\nb.append(3)\nprint(a)\n```", "`[1, 2, 3]`\n\n`b` ו-`a` הם אותו אובייקט.", ""],
];
const EN: Row[] = [
  [1, "Trees", "Max height of an AVL tree with $n$ nodes?", "$\\approx 1.44\\log_2 n$, so $O(\\log n)$.", "gg", { difficulty: "medium", source: "Lecture 4 - AVL trees.pdf, p. 1" }],
  [1, "Trees", "What is the **balance factor** of an AVL node, and which values are allowed?", "Height of the left subtree minus height of the right one.\n\nOnly $-1, 0, 1$.", "g"],
  [1, "Heaps", "Building a heap from $n$ items takes…", "$O(n)$, not $O(n\\log n)$: most nodes are near the leaves and sink only a little.", "ge", { difficulty: "easy" }],
  [1, "Heaps", "Where is the parent of node `i` in a 0-based heap?", "```python\nparent = (i - 1) // 2\n```", "ah", { marked: true }],
  [1, "Graphs", "Why does Dijkstra fail with negative weights?", "Once a vertex leaves the queue its distance is **final**. A negative edge could still shorten it, but it is never checked again.", "h", { difficulty: "hard", marked: true, sourceNoteId: "demo-note-1" }],
  [1, "Graphs", "BFS with adjacency lists runs in […]", "BFS with adjacency lists runs in **$O(V+E)$**", "", { sourceNoteId: "demo-note-2" }],
  [1, "Hashing", "What is the **load factor** of a hash table?", "$\\alpha = \\dfrac{n}{m}$: items divided by slots.", ""],
  [1, "Recursion", "Solve with the master theorem: $T(n)=2T(n/2)+n$", "$\\Theta(n\\log n)$, because $f(n)=\\Theta(n^{\\log_2 2})$.", "gg", { sourceNoteId: "demo-note-3" }],
  [2, "Fourier transform", "Fourier transform of $\\delta(t)$?", "$1$ at every frequency.", "ge", { difficulty: "easy" }],
  [2, "LTI systems", "When is an LTI system **BIBO stable**?", "When its impulse response is absolutely integrable:\n\n$$\\int_{-\\infty}^{\\infty}|h(t)|\\,dt<\\infty$$", "g"],
  [2, "Sampling", "What does the Nyquist sampling theorem say?", "A signal band-limited to $f_{max}$ is recovered exactly if $f_s > 2f_{max}$.", "gge"],
  [2, "Sampling", "What is aliasing?", "Different frequencies look the same when sampled too slowly.", ""],
  [3, "Partial derivatives", "Which way does $\\nabla f$ point?", "The direction of steepest ascent, perpendicular to the level curve.", "gge"],
  [3, "Integrals", "What is the Jacobian for polar coordinates?", "$|J| = r$, so $dx\\,dy = r\\,dr\\,d\\theta$.", "gg"],
  [5, "Python", "What does this print?\n\n```python\na = [1, 2]\nb = a\nb.append(3)\nprint(a)\n```", "`[1, 2, 3]`\n\n`b` and `a` are the same object.", ""],
];

/** Each past answer goes through the real scheduler, so the numbers on the screen are the app's own. */
export async function demoCards(he: boolean, cid: (n: number) => string, now = Date.now()) {
  const logs: ReviewLog[] = [];
  const cards = (he ? HE : EN).map(([n, topic, front, back, grades = "", more], i) => {
    // The last answer was as many days ago as the card now has to wait, for some; the others are still resting.
    const run = (start: number) => {
      let c: Card = { ...newCard({ courseId: cid(n), front, back, tags: [topic] }, start), ...more, id: `demo-card-${i + 1}` }, at = start; const mine: ReviewLog[] = [];
      [...grades].forEach((g, k) => { if (k) at = c.due + 10 * 3600_000; mine.push({ ...logOf(c, G[g], 4000 + k * 900, at), id: `demo-log-${i + 1}-${k}` }); c = review(c, G[g], at); });
      return { c, at, mine };
    };
    if (!grades) return { ...run(now - 3600_000).c };
    const first = run(now), gap = first.at - now, rest = i % 3 === 0 ? 1 : first.c.interval + (i % 3); // due again, or answered yesterday
    const done = run(studyDay(now, -rest) + 14 * 3600_000 - gap);
    logs.push(...done.mine);
    return done.c;
  });
  await db.flashcards.bulkPut(cards);
  await db.reviewLogs.bulkPut(logs);
}
