/** Shared by the grading export and the PDF studio. */
/** Where an upright picture goes on a page that carries its own rotation. */
export function placeOn(box: { x: number; y: number; width: number; height: number }, rotation: number): { x: number; y: number; width: number; height: number; angle: number } {
  const { x, y, width: w, height: h } = box, r = ((rotation % 360) + 360) % 360;
  if (r === 90) return { x: x + w, y, width: h, height: w, angle: 90 };
  if (r === 180) return { x: x + w, y: y + h, width: w, height: h, angle: 180 };
  if (r === 270) return { x, y: y + h, width: h, height: w, angle: 270 };
  return { x, y, width: w, height: h, angle: 0 };
}
