/**
 * Before the app opens: the landing page for someone new, else the code (LockForm). Only the choice between the two is in
 * the first download: a newcomer reads the landing page without the form, and for whoever comes back index.html asks for it at once.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { vault } from "../crypto/vault";
import { onPhone, staysOnPhone } from "../lib/phone";
import { pendingPair } from "../moodle/pairLink";

/** Its own chunk: only new visitors download it. */
export const Landing = lazy(() => import("../landing/Landing"));
const loadForm = () => import("./LockForm");
const LockForm = lazy(loadForm);
const empty = <div className="min-h-dvh" />;

export function LockScreen() {
  const [exists, setExists] = useState<boolean | null>(null);
  const [started, setStarted] = useState(() => !!pendingPair()); // came with a code from the computer: nothing to explain
  const [bridge, setBridge] = useState(false); // on a phone, before connecting Moodle: "easier on a computer"
  const way = useRef<string>(undefined); // "moodle": straight to connecting once the code is chosen
  useEffect(() => { void vault.exists().then(setExists); }, []);
  const landing = exists === false && !started;
  // Ready by the time the button on the landing page is pressed.
  useEffect(() => { if (!landing) return; const id = setTimeout(() => void loadForm().catch(() => {}), 2500); return () => clearTimeout(id); }, [landing]);

  if (exists === null) return empty;
  if (landing) return <Suspense fallback={empty}><Landing onStart={(w) => { way.current = w; setBridge(w === "moodle" && onPhone() && !staysOnPhone()); setStarted(true); scrollTo(0, 0); }} /></Suspense>;
  return <Suspense fallback={empty}><LockForm had={exists} way={way.current} startBridge={bridge} onAbout={() => { setExists(false); setStarted(false); }} /></Suspense>;
}
