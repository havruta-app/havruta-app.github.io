/**
 * Split view: a screen in half a window should look as it does in a narrow window, but `sm:`, `md:`, `lg:` and `xl:` ask
 * about the whole window. Once tabs are loaded, every "from this width" rule is told to skip panes narrower than its
 * width: WorkspaceViewport marks them pn-s (<640), pn-m (<768), pn-l (<1024), pn-x (<1280). Phone rules are copied for pn-s.
 * :where() adds no weight, so outside a narrow pane nothing changes. Done here and not in the build, so nobody else downloads it.
 */
const CLASS: Record<number, string> = { 640: "pn-s", 768: "pn-m", 1024: "pn-l", 1280: "pn-x" };
const px = (m: RegExpExecArray) => (m[2] === "rem" ? +m[1] * 16 : +m[1]);

/** What a media query asks for: at least a known width, or a phone. */
export function paneRule(query: string): { from?: string; phone?: string } | null {
  let m = /(?:min-width:\s*|width\s*>=\s*)([\d.]+)(rem|px)/.exec(query);
  if (/^not\b/.test(query)) return m && px(m) === 640 ? { phone: "pn-s" } : null;
  if (m) return CLASS[px(m)] ? { from: CLASS[px(m)] } : null;
  m = /(?:max-width:\s*|width\s*<=?\s*)([\d.]+)(rem|px)/.exec(query);
  return m && px(m) >= 639 && px(m) <= 640 ? { phone: "pn-s" } : null;
}

/** Adds a condition to each selector of a list, before any ::before or ::after. */
export function conditioned(selectors: string, where: string): string {
  const out = [""];
  let depth = 0;
  for (let i = 0; i < selectors.length; i++) {
    const c = selectors[i];
    if (c === "\\") { out[out.length - 1] += c + selectors[++i]; continue; }
    if (c === "(" || c === "[") depth++; else if (c === ")" || c === "]") depth--;
    if (c === "," && !depth) out.push(""); else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim().replace(/((?:::[\w-]+(?:\([^)]*\))?(?::[\w-]+)*)?)$/, (end) => where + end)).join(",");
}

type Box = CSSGroupingRule | CSSStyleSheet | CSSStyleRule;
const done = new WeakSet<object>();
function mark(box: Box, where: string) {
  for (const r of [...box.cssRules]) {
    if (r instanceof CSSStyleRule) r.selectorText = conditioned(r.selectorText, where);
    else if (r instanceof CSSGroupingRule) mark(r, where);
  }
}
function fit(box: Box) {
  for (let i = 0; i < box.cssRules.length; i++) {
    const r = box.cssRules[i];
    if (r instanceof CSSMediaRule) {
      const want = paneRule(r.conditionText);
      if (want) {
        const where = want.from ? `:where(:not(.${want.from} *))` : `:where(.${want.phone} *)`;
        // Nested in its rule (the dev server's CSS): its declarations need a rule to carry the condition.
        const inner = [...r.cssRules].filter((x) => x.constructor.name === "CSSNestedDeclarations").map((x) => x.cssText).join(" ");
        if (want.phone) {
          const copy = inner ? `&${where}{${inner}}` : null;
          if (copy) { box.insertRule(copy, i + 1); i++; } else {
            box.insertRule(`@media all{${[...r.cssRules].map((x) => x.cssText).join("")}}`, i + 1);
            mark(box.cssRules[++i] as CSSMediaRule, where);
          }
        } else if (inner) { while (r.cssRules.length) r.deleteRule(0); r.insertRule(`&${where}{${inner}}`, 0); } else mark(r, where);
        continue;
      }
    }
    if ("cssRules" in r) fit(r as CSSGroupingRule);
  }
}

/** Now, and for the styles of every screen opened later. */
export function fitPanes() {
  const all = () => {
    for (const sheet of document.styleSheets) {
      if (done.has(sheet)) continue;
      try { fit(sheet); done.add(sheet); } catch { /* someone else's style sheet, or still loading */ }
    }
  };
  all();
  new MutationObserver((list) => {
    for (const n of list.flatMap((m) => [...m.addedNodes])) if (n instanceof HTMLLinkElement) n.addEventListener("load", all);
    all();
  }).observe(document.head, { childList: true });
}
