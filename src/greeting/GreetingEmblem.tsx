/** The small drawing next to the greeting: the time of day, or the weather at the campus when it is worth showing. */
import type { ReactNode } from "react";
import type { DayPart, WeatherMood } from "./context";

const GOLD = "#F5B82E", SKY = "#60A5FA", LAV = "#A78BFA";
const line = { fill: "none", strokeWidth: 2, strokeLinecap: "round" } as const;
const moon = (x = 0, y = 0) => <path d={`M${19 + x} ${17.5 + y}A8.5 8.5 0 1 1 ${11.5 + x} ${6 + y}a7 7 0 0 0 ${7.5} ${11.5}Z`} fill={LAV} />;
const star = (x: number, y: number, r: number, late = false) => <path className={`em-twinkle${late ? " em-late" : ""}`} fill={GOLD} d={`M${x} ${y - r}q${r * 0.2} ${r * 0.8} ${r} ${r}q${-r * 0.8} ${r * 0.2} ${-r} ${r}q${-r * 0.2} ${-r * 0.8} ${-r} ${-r}q${r * 0.8} ${-r * 0.2} ${r} ${-r}Z`} />;
const cloud = (y = 0) => <path className="em-cloud" d={`M8 ${20 + y}a4.5 4.5 0 0 1 .6-8.9A6 6 0 0 1 20 ${12.2 + y}a4 4 0 0 1 .5 7.8Z`} />;
const drop = (x: number, c: string, late = false) => <path className={`em-drop${late ? " em-late" : ""}`} d={`M${x} 20.5l-1.2 3.5`} stroke={c} {...line} />;
const rays = (cx: number, cy: number, angles: number[], color: string) => angles.map((a) => { const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180), p = (r: number) => `${(cx + c * r).toFixed(1)} ${(cy + s * r).toFixed(1)}`; return <path key={a} d={`M${p(8)}L${p(10.5)}`} stroke={color} {...line} />; });

const ART: Record<DayPart | Exclude<WeatherMood, "clear">, ReactNode> = {
  morning: <><g className="em-glow">{rays(14, 18, [-150, -120, -90, -60, -30], GOLD)}</g><path d="M8.5 19a5.5 5.5 0 0 1 11 0Z" fill={GOLD} /><path d="M4 22.5q10-3.2 20 0" stroke={SKY} {...line} /></>,
  noon: <><g className="em-glow">{rays(14, 14, [0, 90, 180, 270], GOLD)}{rays(14, 14, [45, 135, 225, 315], SKY)}</g><circle cx="14" cy="14" r="5.5" fill={GOLD} /></>,
  evening: <><path d="M4.5 17a9.5 9.5 0 0 1 19 0" stroke={LAV} opacity=".55" {...line} /><path className="em-glow" d="M8.5 17a5.5 5.5 0 0 1 11 0Z" fill={GOLD} /><path d="M4 20.5h20M9 24h10" stroke={LAV} {...line} /></>,
  night: <>{moon(-1, 2)}{star(20.5, 7, 3)}{star(24, 13.5, 1.9, true)}</>,
  late: <>{moon(-2, 3)}<g className="em-drift"><path d="M17.5 5h4l-4 4.5h4" stroke={GOLD} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></g>{star(24, 14, 1.8, true)}</>,
  cloud: <><circle cx="19" cy="9" r="4" fill={GOLD} />{cloud(1)}</>,
  wind: <>{cloud(-4)}<path className="em-drift" d="M5 20.5h12.5M9 24.5h11" stroke={SKY} {...line} /></>,
  rain: <>{cloud(-3)}{drop(9.5, SKY)}{drop(14.5, GOLD, true)}{drop(19.5, SKY)}</>,
  storm: <>{cloud(-3)}{drop(8.5, SKY)}<path className="em-glow" d="M15.5 17l-3 4.5h3.5l-2 4" stroke={GOLD} strokeLinejoin="round" {...line} />{drop(20.5, SKY, true)}</>,
  snow: <>{cloud(-3)}{[9.5, 14.5, 19.5].map((x, i) => <circle key={x} className={`em-drop${i % 2 ? " em-late" : ""}`} cx={x} cy={21.5 + (i % 2) * 2} r="1.4" fill={i % 2 ? LAV : SKY} />)}</>,
};

export function GreetingEmblem({ part, mood }: { part: DayPart; mood?: WeatherMood }) {
  // Clear sky is the time of day itself; plain clouds are only news in daylight.
  const kind = !mood || mood === "clear" || (mood === "cloud" && (part === "night" || part === "late")) ? part : mood;
  return <svg aria-hidden data-emblem={kind} viewBox="0 0 28 28" className="h-7 w-7 shrink-0 sm:h-8 sm:w-8">{ART[kind]}</svg>;
}
