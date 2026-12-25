/** The two canvases of the spinning core (see orbit.ts). `children` stand between the far half and the near half of the rings. */
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { reducedMotion } from "../components/fx";
import { startOrbit, type Orbit } from "./orbit";

export function HavrutaOrbit3DCanvas({ orbit, onTilt, children }: { orbit: RefObject<Orbit | null>; onTilt: (rx: number, ry: number) => void; children: ReactNode }) {
  const back = useRef<HTMLCanvasElement>(null), front = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const o = startOrbit(back.current!, front.current!, reducedMotion(), onTilt);
    orbit.current = o;
    return () => { o.stop(); orbit.current = null; };
  }, [orbit, onTilt]);
  return (
    <>
      <div className="l-orbit" aria-hidden><canvas ref={back} data-orbit /></div>
      {children}
      <div className="l-orbit l-orbit-front" aria-hidden><canvas ref={front} /></div>
    </>
  );
}
