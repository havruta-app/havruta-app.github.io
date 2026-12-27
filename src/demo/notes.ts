/** The demo's notebook: Hebrew with English terms, formulas, code, links between notes, folders, and one note of no course. */
import type { Note } from "../notes/notes";
import { GENERAL } from "../notes/tree";

const r = String.raw;
type Row = [id: string, course: number, title: string, body: string, more: Partial<Note>];
const HE: Row[] = [
  ["demo-note-1", 1, "דייקסטרה", r`## רעיון
מוציאים מהתור את הקודקוד עם המרחק הקטן ביותר ומרפים את שכניו. עובד רק כשכל המשקלים **אי-שליליים**.

סיבוכיות: $O((V+E)\log V)$ עם ערימה בינארית (binary heap).

> [!note] חשוב למבחן
> לא עובד עם משקלים שליליים: ראו [[בלמן-פורד]].

## קוד
${"```"}python
while heap:
    d, u = heappop(heap)
    if d > dist[u]: continue
    for v, w in graph[u]:
        if d + w < dist[v]:
            dist[v] = d + w
            heappush(heap, (dist[v], v))
${"```"}

## השוואה
| אלגוריתם | משקלים | סיבוכיות |
| --- | --- | --- |
| [[BFS]] | ללא | $O(V+E)$ |
| Dijkstra | אי-שליליים | $O((V+E)\log V)$ |

- [x] לכתוב הוכחת נכונות
- [ ] לפתור את שאלה 3 מ-2024`, { unit: "גרפים", pinToCheatSheet: true, tags: ["exam"] }],
  ["demo-note-2", 1, "BFS", "מרחקים בגרף לא ממושקל: $O(V+E)$. כשיש משקלים עוברים ל-[[דייקסטרה]].\n\n```python\nq = deque([s]); dist[s] = 0\n```", { unit: "גרפים", pinToCheatSheet: true }],
  ["demo-note-3", 1, "משפט המאסטר", r`$T(n)=aT(n/b)+f(n)$

$$T(n)=\Theta(n^{\log_b a})\text{ if } f(n)=O(n^{\log_b a-\epsilon})$$`, { unit: "רקורסיה", pinToCheatSheet: true }],
  ["demo-note-lec5", 1, "הרצאה 5: גרפים", r`# מה למדנו
- ייצוג גרף: ==רשימות שכנות== (adjacency lists) מול מטריצה
- סריקה לרוחב, ראו [[BFS]]
- מסלולים קלים, ראו [[דייקסטרה]]

# לשאול בתרגול
1. למה צריך את ${"`"}if d > dist[u]${"`"}?
2. מה קורה כש-$E = \Theta(V^2)$?`, { folder: "הרצאות", unit: "גרפים" }],
  ["demo-note-lec4", 1, "הרצאה 4: ערימות", r`בניית ערימה (build-heap) לוקחת $O(n)$ ולא $O(n\log n)$, כי

$$\sum_{h=0}^{\log n}\frac{n}{2^{h+1}}\cdot O(h)=O(n)$$

הוצאת מינימום: $O(\log n)$.`, { folder: "הרצאות", unit: "ערימות" }],
  ["demo-note-general", 0, "תוכנית לתקופת המבחנים", "- [x] לסגור את לוח המבחנים\n- [ ] דף נוסחאות במבני נתונים: [[משפט המאסטר]], [[דייקסטרה]]\n- [ ] לקבוע עם הקבוצה סימולציה", {}],
];
const EN: Row[] = [
  ["demo-note-1", 1, "Dijkstra", HE[0][3].replace(/^## רעיון\n[^\n]+/, "## Idea\nPop the vertex with the smallest distance and relax its neighbours. Works only with **non-negative** weights.").replace("סיבוכיות: $O((V+E)\\log V)$ עם ערימה בינארית (binary heap).", "Complexity: $O((V+E)\\log V)$ with a binary heap.").replace("חשוב למבחן", "For the exam").replace("לא עובד עם משקלים שליליים: ראו [[בלמן-פורד]].", "No negative weights: see [[Bellman-Ford]].").replace("## קוד", "## Code").replace("## השוואה", "## Compare").replace("| אלגוריתם | משקלים | סיבוכיות |", "| Algorithm | Weights | Complexity |").replace("| ללא |", "| none |").replace("| אי-שליליים |", "| non-negative |").replace("לכתוב הוכחת נכונות", "Write the correctness proof").replace("לפתור את שאלה 3 מ-2024", "Solve question 3 of 2024"), { unit: "Graphs", pinToCheatSheet: true, tags: ["exam"] }],
  ["demo-note-2", 1, "BFS", "Distances in an unweighted graph: $O(V+E)$. With weights, use [[Dijkstra]].\n\n```python\nq = deque([s]); dist[s] = 0\n```", { unit: "Graphs", pinToCheatSheet: true }],
  ["demo-note-3", 1, "Master theorem", HE[2][3], { unit: "Recursion", pinToCheatSheet: true }],
  ["demo-note-lec5", 1, "Lecture 5: graphs", "# What we covered\n- Representing a graph: ==adjacency lists== or a matrix\n- Breadth-first search, see [[BFS]]\n- Shortest paths, see [[Dijkstra]]\n\n# To ask in class\n1. Why do we need `if d > dist[u]`?\n2. What happens when $E = \\Theta(V^2)$?", { folder: "Lectures", unit: "Graphs" }],
  ["demo-note-lec4", 1, "Lecture 4: heaps", HE[4][3].replace("בניית ערימה (build-heap) לוקחת $O(n)$ ולא $O(n\\log n)$, כי", "Building a heap takes $O(n)$, not $O(n\\log n)$, because").replace("הוצאת מינימום", "Extract-min"), { folder: "Lectures", unit: "Heaps" }],
  ["demo-note-general", 0, "Exam season plan", "- [x] Settle the exam calendar\n- [ ] Formula sheet for data structures: [[Master theorem]], [[Dijkstra]]\n- [ ] Set a mock exam with the group", {}],
];
/** `at`: now, in ms. The first note is the newest, so it is the one that opens. */
export const demoNotes = (he: boolean, cid: (n: number) => string, at: number): Note[] => (he ? HE : EN).map(([id, n, title, body, more], i) => ({ id, courseId: n ? cid(n) : GENERAL, title, body, tags: [], versions: [], createdAt: at, updatedAt: at - (i + 11) * 60_000, ...more }));
