// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useFocusTrap } from "../src/components/useFocusTrap";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let bump: () => void = () => {};
let closed = 0;
function Dialog() {
  const [, setN] = useState(0);
  bump = () => setN((n) => n + 1);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, () => { closed++; }); // inline arrow, a new function every render
  return <div ref={box} role="dialog"><input id="first" /><input id="second" /></div>;
}

describe("useFocusTrap", () => {
  it("keeps the caret in the field being typed in when the parent re-renders", async () => {
    const opener = document.createElement("button"); document.body.append(opener); opener.focus();
    const host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<Dialog />));
    expect(document.activeElement?.id).toBe("first");
    (document.getElementById("second") as HTMLInputElement).focus();
    for (let i = 0; i < 3; i++) await act(async () => bump()); // e.g. a live query or a sync
    expect(document.activeElement?.id).toBe("second");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(closed).toBe(1);
    await act(async () => root.unmount());
    expect(document.activeElement).toBe(opener); // focus goes back to what opened it
  });
});
