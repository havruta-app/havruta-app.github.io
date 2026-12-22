/**
 * The assistant in demo mode: fixed answers, streamed like real ones, with citations into the demo material.
 * No key, no cost and no network. The same question always gets the same answer.
 */
import type { ChatOptions, Usage } from "../llm/client";

interface Src { id: number; name: string; text: string }
export function readSources(block: string): Src[] {
  return [...block.matchAll(/<source id="(\d+)" name="([^"]*)"[^>]*>\n([\s\S]*?)\n<\/source>/g)].map((m) => ({ id: Number(m[1]), name: m[2], text: m[3] }));
}

/** {{word|word}} becomes the number of the first passage that has one of the words, or nothing. */
export function linkSources(text: string, src: Src[]): string {
  return text.replace(/ ?\{\{([^}]+)\}\}/g, (_, w: string) => { const re = new RegExp(w, "i"), s = src.find((x) => re.test(x.text)); return s ? ` [${s.id}]` : ""; });
}

const TOPICS: { re: RegExp; he: string; en: string }[] = [
  { re: /avl|איזון|רוטצי|rotation|balanc/i,
    he: "**עץ AVL** הוא עץ חיפוש בינארי שבו, בכל קודקוד, הגבהים של שני תתי-העצים שונים לכל היותר ב-1 {{הגדרה: עץ AVL}}.\n\n### למה זה טוב\nהאיזון שומר על גובה $h = O(\\log n)$, ולכן חיפוש, הכנסה ומחיקה עולים $O(\\log n)$ {{1\\.44}}.\n\n### ארבעת המקרים אחרי הכנסה\n| מקרה | מה קרה | תיקון |\n|---|---|---|\n| LL | הכנסה לשמאל של השמאלי | רוטציה ימינה |\n| RR | הכנסה לימין של הימני | רוטציה שמאלה |\n| LR | הכנסה לימין של השמאלי | שמאלה ואז ימינה |\n| RL | הכנסה לשמאל של הימני | ימינה ואז שמאלה |\n\nאחרי הכנסה מספיק לתקן את הקודקוד הלא מאוזן **הראשון** בדרך למעלה {{הקודקוד הראשון}}.\n\n```python\ndef rotate_right(y):\n    x = y.left\n    y.left, x.right = x.right, y  # y goes down, x goes up\n    update_height(y); update_height(x)\n    return x\n```\n\n**לבדיקה עצמית:** הכניסו לפי הסדר 3, 2, 1. איזה מקרה קיבלתם?",
    en: "An **AVL tree** is a binary search tree in which, at every node, the heights of the two subtrees differ by at most 1 {{Definition: AVL}}.\n\n### Why it helps\nBalance keeps the height $h = O(\\log n)$, so search, insert and delete take $O(\\log n)$ {{1\\.44}}.\n\n### The four cases after an insert\n| Case | What happened | Fix |\n|---|---|---|\n| LL | insert into the left of the left child | rotate right |\n| RR | insert into the right of the right child | rotate left |\n| LR | insert into the right of the left child | left, then right |\n| RL | insert into the left of the right child | right, then left |\n\nAfter an insert it is enough to fix the **first** unbalanced node on the way up {{first unbalanced}}.\n\n```python\ndef rotate_right(y):\n    x = y.left\n    y.left, x.right = x.right, y  # y goes down, x goes up\n    update_height(y); update_height(x)\n    return x\n```\n\n**Check yourself:** insert 3, 2, 1 in that order. Which case is it?" },
  { re: /dijkstra|דייקסטרה|bfs|dfs|גרף|graph|מסלול|shortest/i,
    he: "**דייקסטרה** מוצא מרחקים קצרים מקודקוד אחד, כל עוד המשקלים אי-שליליים {{אי-שליליים}}.\n\n1. קובעים $d(s)=0$ ולכל השאר $\\infty$.\n2. מוציאים מהתור את הקודקוד עם המרחק הקטן ביותר.\n3. מרפים כל קשת יוצאת: $d(v) \\leftarrow \\min(d(v),\\ d(u)+w(u,v))$ {{הרפיה}}.\n\nעם ערימה בינארית זה עולה:\n\n$$T = O((V+E)\\log V)$$\n\n**מתי לא להשתמש?** אם יש משקל שלילי עוברים לבלמן-פורד, ובגרף לא ממושקל BFS פשוט יותר, $O(V+E)$ {{V\\+E}}.",
    en: "**Dijkstra** finds shortest distances from one vertex, as long as no weight is negative {{non-negative}}.\n\n1. Set $d(s)=0$ and everything else to $\\infty$.\n2. Pop the vertex with the smallest distance.\n3. Relax each outgoing edge: $d(v) \\leftarrow \\min(d(v),\\ d(u)+w(u,v))$ {{relax}}.\n\nWith a binary heap this costs:\n\n$$T = O((V+E)\\log V)$$\n\n**When not to use it:** with a negative weight move to Bellman-Ford, and in an unweighted graph BFS is simpler, $O(V+E)$ {{V\\+E}}." },
  { re: /תוכנית|מבחן|חזרה|plan|exam|revis/i,
    he: "הנה תוכנית קצרה, לפי החומר וההגשות הפתוחות:\n\n1. **היום:** עצי AVL. לפתור הכנסה ומחיקה אחת מכל מקרה {{AVL}}.\n2. **מחר:** גרפים. להריץ דייקסטרה ביד על גרף של 6 קודקודים {{הרפיה|ערימה}}.\n3. **מחרתיים:** מבחן עבר אחד עם שעון, ואז רק הטעויות.\n4. **יום לפני:** דף הנוסחאות והכרטיסיות שסימנתם כקשות.\n\nכדאי להתחיל בנושא שבו אתם הכי פחות בטוחים. מה הוא?",
    en: "A short plan, from the material and your open deadlines:\n\n1. **Today:** AVL trees. Solve one insert and one delete of each case {{AVL}}.\n2. **Tomorrow:** graphs. Run Dijkstra by hand on six vertices {{relax|heap}}.\n3. **The day after:** one past exam with a timer, then only the mistakes.\n4. **The day before:** the formula sheet and the cards you marked hard.\n\nStart with the topic you are least sure of. Which one is it?" },
];

const CARDS = {
  he: [["מה תנאי האיזון בעץ AVL?", "בכל קודקוד הגבהים של תתי-העצים שונים לכל היותר ב-1"], ["כמה עולה חיפוש בעץ AVL?", "$O(\\log n)$"], ["הסיבוכיות של דייקסטרה עם ערימה בינארית היא {{c1::$O((V+E)\\log V)$}}", "עם ערימת פיבונאצ׳י: $O(E+V\\log V)$"], ["מתי דייקסטרה נכשל?", "כשיש קשת במשקל שלילי"]],
  en: [["What is the balance condition of an AVL tree?", "At every node the subtree heights differ by at most 1"], ["What does a search in an AVL tree cost?", "$O(\\log n)$"], ["Dijkstra with a binary heap runs in {{c1::$O((V+E)\\log V)$}}", "With a Fibonacci heap: $O(E+V\\log V)$"], ["When does Dijkstra fail?", "When an edge has a negative weight"]],
};
const QUIZ = {
  he: [{ q: "הכנסנו לעץ AVL ריק את 3, 2, 1. איזה מקרה קיבלנו?", options: ["LL", "RR", "LR", "RL"], answer: 0, explain: "1 נכנס לשמאל של הבן השמאלי, ולכן רוטציה אחת ימינה." }, { q: "מה הגובה של עץ AVL עם n קודקודים?", options: ["$O(\\log n)$", "$O(n)$", "$O(\\sqrt n)$", "$O(1)$"], answer: 0, explain: "האיזון חוסם את הגובה בערך ב-$1.44\\log_2 n$." }, { q: "באיזה גרף דייקסטרה עלול לטעות?", options: ["גרף לא מכוון", "גרף עם משקל שלילי", "גרף דליל", "גרף עם מעגל"], answer: 1, explain: "קודקוד שיצא מהתור לא נבדק שוב, גם אם מתגלה אחר כך מסלול זול יותר." }],
  en: [{ q: "We insert 3, 2, 1 into an empty AVL tree. Which case is it?", options: ["LL", "RR", "LR", "RL"], answer: 0, explain: "1 goes to the left of the left child, so one right rotation fixes it." }, { q: "What is the height of an AVL tree with n nodes?", options: ["$O(\\log n)$", "$O(n)$", "$O(\\sqrt n)$", "$O(1)$"], answer: 0, explain: "Balance bounds the height at about $1.44\\log_2 n$." }, { q: "In which graph can Dijkstra be wrong?", options: ["an undirected graph", "a graph with a negative weight", "a sparse graph", "a graph with a cycle"], answer: 1, explain: "A vertex that left the queue is never checked again, even if a cheaper path turns up." }],
};

/** The whole answer, before it is streamed. */
export function demoAnswer(o: Pick<ChatOptions, "system" | "turns">): string {
  const last = o.turns[o.turns.length - 1]?.text ?? "", src = readSources(last);
  const question = last.replace(/<sources>[\s\S]*?<\/sources>/, "").trim();
  const he = /Answer in Hebrew|in Hebrew/.test(o.system);
  if (/JSON array only/.test(o.system)) return JSON.stringify(/practice quiz/.test(o.system) ? QUIZ[he ? "he" : "en"] : CARDS[he ? "he" : "en"].map(([front, back]) => ({ front, back })));
  const topic = TOPICS.find((x) => x.re.test(question));
  if (topic) return linkSources(he ? topic.he : topic.en, src);
  const top = src.slice(0, 3).map((s) => `- **${s.name}**: ${s.text.replace(/\s+/g, " ").replace(/[`$#*|]/g, "").slice(0, 150).trim()}… [${s.id}]`).join("\n");
  return he
    ? `זו תשובה לדוגמה: במצב הדגמה שום דבר לא נשלח ל-AI.\n\n${top ? `אלה המקומות בחומר שהכי קרובים לשאלה:\n${top}\n\n` : ""}עם מפתח משלכם העוזר עונה על כל שאלה, ומצביע על המקור לכל טענה. נסו כאן לשאול על **עצי AVL** או על **דייקסטרה**.`
    : `This is a sample answer: in demo mode nothing is sent to an AI.\n\n${top ? `The places in the material closest to your question:\n${top}\n\n` : ""}With your own key the assistant answers any question and points to the source of each claim. Here, try asking about **AVL trees** or **Dijkstra**.`;
}

export async function demoStream(o: ChatOptions): Promise<Usage> {
  const text = demoAnswer(o), json = text.startsWith("[");
  for (const part of json ? [text] : text.match(/[\s\S]{1,14}/g) ?? []) {
    if (o.signal?.aborted) throw new DOMException("Stopped", "AbortError");
    await new Promise((r) => setTimeout(r, json ? 250 : 14));
    if (o.signal?.aborted) throw new DOMException("Stopped", "AbortError");
    o.onText(part);
  }
  return { input: 0, output: 0, costUsd: 0 };
}

/** Two "lectures" of the demo's Data Structures course, already read, so questions have something to cite. */
export function demoDocs(he: boolean): { title: string; pages: [number, string][] }[] {
  return he ? [
    { title: "הרצאה 4 - עצי AVL.pdf", pages: [
      [15, "הגדרה: עץ AVL הוא עץ חיפוש בינארי שבו לכל קודקוד הפרש הגבהים בין תת-העץ השמאלי לתת-העץ הימני הוא לכל היותר 1. ההפרש נקרא גורם האיזון של הקודקוד."],
      [16, "משפט: הגובה של עץ AVL עם n קודקודים הוא לכל היותר 1.44 log n בקירוב. הוכחה באמצעות עצי פיבונאצ׳י: העץ הדליל ביותר בגובה h מורכב מעצים דלילים בגובה h-1 ו-h-2. מסקנה: חיפוש, הכנסה ומחיקה בזמן O(log n)."],
      [17, "איזון אחרי הכנסה: עולים מהעלה החדש אל השורש ומעדכנים גבהים. הקודקוד הראשון שאינו מאוזן מתוקן בעזרת רוטציה אחת או שתיים, ואחרי התיקון הגובה חוזר לקדמותו, לכן אין צורך להמשיך. ארבעת המקרים: LL, RR, LR, RL."],
      [18, "מחיקה: ייתכן שיידרשו רוטציות בכמה רמות עד השורש, ולכן מספר הרוטציות הוא O(log n)."] ] },
    { title: "הרצאה 7 - מסלולים קצרים.pdf", pages: [
      [3, "אלגוריתם דייקסטרה: מרחקים קצרים ממקור יחיד בגרף שבו כל המשקלים אי-שליליים. מחזיקים תור עדיפויות של קודקודים לפי המרחק הידוע."],
      [4, "הרפיה של קשת (u,v): אם d(u)+w(u,v) קטן מ-d(v), מעדכנים את d(v) ואת הקודם שלו. עם ערימה בינארית הסיבוכיות היא O((V+E) log V)."],
      [5, "BFS בגרף לא ממושקל מוצא מרחקים בזמן O(V+E). אם יש משקל שלילי משתמשים בבלמן-פורד בזמן O(VE)."] ] },
  ] : [
    { title: "Lecture 4 - AVL trees.pdf", pages: [
      [15, "Definition: AVL tree. A binary search tree in which, at every node, the heights of the left and right subtrees differ by at most 1. The difference is the balance factor of the node."],
      [16, "Theorem: the height of an AVL tree with n nodes is at most about 1.44 log n. Proof with Fibonacci trees: the sparsest tree of height h is made of sparsest trees of heights h-1 and h-2. So search, insert and delete take O(log n)."],
      [17, "Rebalancing after an insert: walk up from the new leaf to the root and update heights. The first unbalanced node is fixed with one or two rotations; its height is then as before, so there is no need to go on. Four cases: LL, RR, LR, RL."],
      [18, "Deletion may need rotations at several levels up to the root, so O(log n) rotations."] ] },
    { title: "Lecture 7 - Shortest paths.pdf", pages: [
      [3, "Dijkstra's algorithm: single-source shortest distances in a graph where all weights are non-negative. Keep a priority queue of vertices by known distance."],
      [4, "To relax an edge (u,v): if d(u)+w(u,v) is less than d(v), update d(v) and its predecessor. With a binary heap the running time is O((V+E) log V)."],
      [5, "BFS finds distances in an unweighted graph in O(V+E). With a negative weight use Bellman-Ford, O(VE)."] ] },
  ];
}
