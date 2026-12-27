/** The studio's own icons, in the app's style (24px grid, 1.75 stroke). The rest come from AppIcons. */
import { AppIcon } from "../components/ui/AppIcons";

const P: Record<string, string> = {
  ball: "M5 19l1.2-4.6L16.6 4a1.9 1.9 0 0 1 2.7 0l.7.7a1.9 1.9 0 0 1 0 2.7L9.6 17.8zM5 19l3-3",
  fountain: "M12 21l-5-9.5L10 4h4l3 7.5zM12 21v-8M10.7 11.7a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0",
  pencilTip: "M4 20l1.2-4.4L15.8 5a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.4 18.8zM13.5 7.3l3.2 3.2M6 14.8l3.2 3.2",
  lasso: "M12 4c5 0 8.5 2.4 8.5 5.7S17 15.4 12 15.4c-1.3 0-2.5-.2-3.6-.5M7 14.1c-2.2-1-3.5-2.6-3.5-4.4C3.5 6.4 7 4 12 4M5.7 16.6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M8.5 18.3c.3 1.5-.4 2.6-2 3.2",
  white: "M4.5 9.5h9v9a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5zM6.5 9.5V6.8L9 4.5l2.5 2.3v2.7M16 20h4M17 16h3",
  sigma: "M17.5 7V4.5h-11l6 7.5-6 7.5h11V17",
  snip: "M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M12 9v6M9 12h6",
  axes: "M5 3.5V19h15.5M2.8 6L5 3.5 7.2 6M18 16.8l2.5 2.2-2.5 2.2M8 15c3-1 4-7 9-8",
  double: "M5 19L19 5M11 5h8v8M5 11v8h8",
  tri: "M12 4.5l8.5 15h-17z",
  palm: "M4.5 20c0-3 1.5-5.5 4-6.5M14.5 12.5L20 7a1.6 1.6 0 0 0-2.3-2.3l-5.5 5.5-.7 3zM3 3l18 18",
  dash: "M3.5 12h3.5M10.2 12h3.6M17 12h3.5",
  fill: "M5 5h14v14H5zM5 12l7-7M5 18.5L18.5 5M12 19l7-7",
  bold: "M7.5 5h5.3a3.4 3.4 0 0 1 0 6.8H7.5zM7.5 11.8h6a3.6 3.6 0 0 1 0 7.2h-6z",
  italic: "M10 5h7M7 19h7M14 5l-4 14",
  grip: "M9 6v.1M15 6v.1M9 12v.1M15 12v.1M9 18v.1M15 18v.1",
  rotate: "M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4h-4",
  crop: "M7 3v14h14M3 7h14v14",
  addPage: "M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M13 3v5h5M13 3l5 5v4M18 15v6M15 18h6",
  star2: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z",
};
export function Ic({ n, className = "" }: { n: string; className?: string }) {
  const d = P[n]; if (!d) return <AppIcon n={n} className={className} />;
  return <svg width="1.2em" height="1.2em" className={`ic ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={d} /></svg>;
}
