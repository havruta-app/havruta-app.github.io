import { useEffect, useRef, useState } from "react";
import { solve, type Option, type PlanCourse, type Prefs } from "./model";

export type SolveResult = { options: Option[]; complete: boolean; stuck?: string };

/**
 * The 10 best timetables for a basket, computed in a Web Worker (lazy chunk). Where workers aren't
 * available (tests, very old browsers) it runs on the main thread. `busy` is true while a search runs.
 */
export function useSolve(courses: PlanCourse[], prefs: Prefs | undefined, locked: Record<string, string> | undefined) {
  const [state, setState] = useState<{ result: SolveResult | null; busy: boolean }>({ result: null, busy: false });
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => {
    if (!courses.length || !prefs) { seq.current++; worker.current?.terminate(); worker.current = null; setState({ result: null, busy: false }); return; }
    const id = ++seq.current;
    if (typeof Worker === "undefined") { setState({ result: solve(courses, prefs, locked ?? {}, { cap: 150_000, keep: 10 }), busy: false }); return; }
    setState((s) => ({ ...s, busy: true }));
    // A newer request replaces a running search: restart the worker rather than wait for it.
    worker.current?.terminate();
    const w = new Worker(new URL("./generator.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<{ id: number; result?: SolveResult; error?: string }>) => {
      if (e.data.id !== seq.current) return;
      setState({ result: e.data.result ?? { options: [], complete: true }, busy: false });
      w.terminate(); if (worker.current === w) worker.current = null;
    };
    w.onerror = () => {
      if (id !== seq.current) return;
      setState({ result: solve(courses, prefs, locked ?? {}, { cap: 60_000, keep: 10 }), busy: false });
      w.terminate(); if (worker.current === w) worker.current = null;
    };
    w.postMessage({ id, courses, prefs, locked: locked ?? {} });
  }, [courses, prefs, locked]);
  return state;
}
