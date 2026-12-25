/**
 * The spinning core of the front door: a sphere of light, three gyroscope rings and sparks, in real 3D
 * (every point is rotated and projected, nearer is bigger and brighter) on a plain 2D canvas. No library.
 *
 * Two canvases share one scene. The back one draws everything; the front one draws again only the near half of
 * the rings, so they pass in front of the two study partners who stand between them.
 */
type V3 = [number, number, number];
type Look = { dark: boolean; dots: [string, string, string]; line: string; arc: string[]; ring: [string, string, string]; head: string };

const DARK: Look = { dark: true, dots: ["#F5B82E", "#38BDF8", "#A78BFA"], line: "#5AA9FF", arc: ["#F5B82E", "#38BDF8", "#A78BFA"], ring: ["#F5B82E", "#38BDF8", "#A78BFA"], head: "#FFFFFF" };
const LIGHT: Look = { dark: false, dots: ["#D97706", "#2563EB", "#13294B"], line: "#2563EB", arc: ["#D97706", "#2563EB", "#7C3AED"], ring: ["#D97706", "#2563EB", "#7C3AED"], head: "#13294B" };

const TAU = Math.PI * 2, FOV = 4.2;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Evenly spread points on a ball. */
export function fibonacci(n: number): V3[] {
  const turn = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: n }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y); return [Math.cos(turn * i) * r, y, Math.sin(turn * i) * r]; });
}
/** Pairs of points that are close neighbours. */
export function neighbours(p: V3[]): [number, number][] {
  const near = Math.cos(1.28 * Math.sqrt((2 * TAU) / p.length)), out: [number, number][] = [];
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (dot(p[i], p[j]) > near) out.push([i, j]);
  return out;
}
/** Turned around the vertical axis, tipped towards the viewer, and seen through a lens: [x, y, size, depth]. */
export function project([x, y, z]: V3, yaw: number, pitch: number): [number, number, number, number] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const X = x * cy + z * sy, Z0 = z * cy - x * sy, Y = y * cp - Z0 * sp, Z = y * sp + Z0 * cp, s = FOV / (FOV + Z);
  return [X * s, Y * s, s, Z];
}

/** A small ball of light (dark) or a glass bead (light), drawn once and stamped many times. */
function bead(color: string, dark: boolean) {
  const c = document.createElement("canvas"), g = c.getContext("2d")!; c.width = c.height = 64;
  const f = dark ? g.createRadialGradient(32, 32, 0, 32, 32, 32) : g.createRadialGradient(25, 23, 1, 32, 32, 21);
  if (dark) { f.addColorStop(0, "#fff"); f.addColorStop(0.16, color); f.addColorStop(0.36, `${color}55`); f.addColorStop(1, `${color}00`); }
  else { f.addColorStop(0, "#fff"); f.addColorStop(0.32, color); f.addColorStop(0.94, color); f.addColorStop(1, `${color}00`); }
  g.fillStyle = f; g.fillRect(0, 0, 64, 64);
  return c;
}

// radius, tilt around x, tilt around z, own speed
const RINGS: [number, number, number, number][] = [[1.2, 0.16, 0.12, 0.34], [1.37, 0.95, 0.42, -0.26], [1.56, 0.62, -0.62, 0.2]];

/** How much of the scene a device draws. */
export interface Detail { nodes: number; sparks: number; arcs: number; seg: number; tail: number; dpr: number; /** Frames per second to begin with; 60 falls to 30 by itself when the device can't keep up. */ fps: 30 | 60 }
export const FULL: Detail = { nodes: 200, sparks: 44, arcs: 6, seg: 90, tail: 20, dpr: 2, fps: 60 };
export const LIGHT_SCENE: Detail = { nodes: 60, sparks: 18, arcs: 3, seg: 54, tail: 12, dpr: 1.5, fps: 60 };
/** Phones, computers with few cores and "save data" get the lighter scene; only the weak ones start at half the frames. */
export function detailFor(d: { width: number; cores?: number; saveData?: boolean }): Detail {
  const weak = (d.cores ?? 8) <= 4 || !!d.saveData;
  return weak || d.width < 768 ? { ...LIGHT_SCENE, fps: weak ? 30 : 60 } : FULL;
}

export interface Orbit { drag(dx: number, dy: number): void; release(): void; hover(x: number, y: number): void; stop(): void; readonly yaw: number }

export function startOrbit(back: HTMLCanvasElement, front: HTMLCanvasElement, still: boolean, onTilt: (rx: number, ry: number) => void, detail: Detail = FULL): Orbit {
  const { seg: SEG, tail: TAIL } = detail, light = detail.nodes < 100;
  const g = back.getContext("2d")!, f = front.getContext("2d")!, box = back.parentElement!;
  let w = 0, h = 0, R = 1, dpr = 1, nodes: V3[] = [], links: [number, number][] = [];
  let look = DARK, beads: HTMLCanvasElement[] = [];
  let yaw = 0.6, pitch = 0.3, vy = still ? 0 : 6, vp = 0, held = false, hx = 0, hy = 0, sx = 0, sy = 0, scroll = 0, t = 0, last = 0, raf = 0, seen = true, fps = detail.fps, slow = 0, count = 0;
  const sparks = Array.from({ length: detail.sparks }, (_, i) => ({ p: fibonacci(detail.sparks)[i].map((n, k) => n * (1.35 + ((i * 7 + k) % 10) / 9)) as V3, k: i % 3, o: i * 1.7 }));
  const arcs = Array.from({ length: detail.arcs }, (_, i) => ({ a: 0, b: 1, at: -i * 0.45, k: i % 3 }));
  const spin = 0.3;

  const pick = (arc: (typeof arcs)[number]) => {
    arc.a = Math.floor(Math.random() * nodes.length);
    for (let i = 0; i < 24; i++) { arc.b = Math.floor(Math.random() * nodes.length); const d = dot(nodes[arc.a], nodes[arc.b]); if (d < 0.65 && d > -0.35) break; }
  };
  const theme = () => { look = document.documentElement.classList.contains("dark") ? DARK : LIGHT; beads = [...look.dots, look.head].map((c) => bead(c, look.dark)); if (still || !raf) draw(); };
  const size = () => {
    const r = { width: box.clientWidth, height: box.clientHeight }; if (!r.width || !r.height) return;
    w = r.width; h = r.height; dpr = Math.min(devicePixelRatio || 1, detail.dpr);
    for (const c of [back, front]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    R = Math.min(h / (w < 640 ? 3.02 : 3.45), w / 2.7);
    const n = detail.nodes;
    if (nodes.length !== n) { nodes = fibonacci(n); links = neighbours(nodes); arcs.forEach(pick); }
    draw();
  };

  function ring(c: CanvasRenderingContext2D, i: number, nearOnly: boolean) {
    const [rad, tx, tz, speed] = RINGS[i], a0 = t * speed, cx = Math.cos(tx), sx_ = Math.sin(tx), cz = Math.cos(tz), sz = Math.sin(tz), pts: [number, number, number, number][] = [];
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * TAU, x = Math.cos(a) * rad, z = Math.sin(a) * rad, y = -z * sx_, z2 = z * cx;
      // each ring also turns slowly by itself, which is what makes it a gyroscope and not a saturn
      pts.push(project([x * cz - y * sz, x * sz + y * cz, z2], yaw * 0.55 + a0, pitch));
    }
    // The scale marks of the middle ring disappear when it is seen from its edge
    const face = project([-sz, cz, 0].map((_, k) => [-sz * cx, cz * cx, sx_][k]) as V3, yaw * 0.55 + a0, pitch), marks = clamp(Math.abs(face[3]) * 2.2 - 0.25, 0, 1);
    c.strokeStyle = look.ring[i]; c.lineCap = "butt";
    // On the front canvas a ring never crosses the faces: it fades out above their hands.
    const over = (y: number) => (nearOnly ? clamp((y - 0.1) / 0.28, 0, 1) : 1);
    for (let s = 0; s < SEG; s++) {
      const p = pts[s], q = pts[s + 1], near = clamp(0.5 - p[3] / (rad * 2), 0, 1); if (nearOnly && p[3] > 0) continue;
      const a = (look.dark ? 0.16 + near * 0.6 : 0.24 + near * 0.62) * over(p[1]); if (a < 0.02) continue;
      c.globalAlpha = a; c.lineWidth = (0.7 + near * 1.5) * (i === 1 ? 1 : 1.15) * Math.max(1, R / 150);
      c.beginPath(); c.moveTo(p[0] * R, p[1] * R); c.lineTo(q[0] * R, q[1] * R); c.stroke();
      if (i === 1 && s % 2 === 0 && marks) { c.globalAlpha = a * marks; const k = 1 + (s % 10 === 0 ? 0.06 : 0.032); c.beginPath(); c.moveTo(p[0] * R, p[1] * R); c.lineTo(p[0] * R * k, p[1] * R * k); c.stroke(); }
    }
    // Two pulses racing along every ring, each with a tail
    for (const from of [0, 0.5]) {
      const head = (((t * (0.16 + i * 0.035) * (i === 1 ? -1 : 1) + from) % 1) + 1) % 1 * SEG;
      for (let k = 0; k < TAIL; k++) {
        const s = Math.floor(head - k * (i === 1 ? -1 : 1) + SEG * 2) % SEG, p = pts[s], q = pts[s + 1]; if (nearOnly && p[3] > 0) continue;
        const a = (1 - k / TAIL) ** 1.6 * over(p[1]) * (p[3] > 0 ? 0.55 : 1); if (a < 0.03) continue;
        c.globalAlpha = a; c.lineWidth = (3.4 - k * 0.12) * p[2] * Math.max(1, R / 150); c.beginPath(); c.moveTo(p[0] * R, p[1] * R); c.lineTo(q[0] * R, q[1] * R); c.stroke();
        if (!k) { const d = (look.dark ? 0.2 : 0.13) * R * p[2]; c.globalAlpha = a; c.drawImage(beads[look.dark ? 3 : i === 0 ? 0 : i === 1 ? 1 : 2], p[0] * R - d / 2, p[1] * R - d / 2, d, d); }
      }
    }
  }

  function draw() {
    if (!w || !nodes.length || !beads.length) return;
    for (const c of [g, f]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, back.width, back.height); c.setTransform(dpr, 0, 0, dpr, (w / 2) * dpr, (h / 2) * dpr); c.globalCompositeOperation = "source-over"; c.globalAlpha = 1; }
    // The ball itself: glass with a lit rim, so the points sit on something round
    const body = g.createRadialGradient(-R * 0.35, -R * 0.45, R * 0.05, 0, 0, R * 1.02);
    if (look.dark) { body.addColorStop(0, "rgba(86,150,255,.5)"); body.addColorStop(0.45, "rgba(38,66,170,.34)"); body.addColorStop(0.86, "rgba(20,24,84,.42)"); body.addColorStop(1, "rgba(86,190,255,.5)"); }
    else { body.addColorStop(0, "rgba(255,255,255,1)"); body.addColorStop(0.42, "rgba(206,226,255,.95)"); body.addColorStop(0.84, "rgba(128,172,248,.8)"); body.addColorStop(1, "rgba(58,110,226,.86)"); }
    g.fillStyle = body; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    const halo = g.createRadialGradient(0, 0, R * 0.98, 0, 0, R * 1.5);
    halo.addColorStop(0, look.dark ? "rgba(70,150,255,.5)" : "rgba(58,120,240,.34)"); halo.addColorStop(0.35, look.dark ? "rgba(120,90,255,.16)" : "rgba(120,120,250,.1)"); halo.addColorStop(1, "rgba(80,120,255,0)");
    g.fillStyle = halo; g.beginPath(); g.arc(0, 0, R * 1.5, 0, TAU); g.arc(0, 0, R * 0.985, 0, TAU, true); g.fill();
    if (look.dark) g.globalCompositeOperation = f.globalCompositeOperation = "lighter";

    for (const s of sparks) { const p = project([s.p[0], s.p[1] + Math.sin(t * 0.5 + s.o) * 0.1, s.p[2]], yaw * 0.35 + t * 0.03, pitch), d = (look.dark ? 0.085 : 0.032) * R * p[2]; g.globalAlpha = (0.35 + 0.35 * Math.sin(t * 1.3 + s.o)) * clamp(p[2], 0.4, 1.2); g.drawImage(beads[s.k], p[0] * R - d / 2, p[1] * R - d / 2, d, d); }

    const P = nodes.map((n) => project(n, yaw, pitch));
    // Lines between neighbours, grouped by depth so a whole net is five strokes
    g.strokeStyle = look.line;
    for (let b = 0; b < 5; b++) {
      g.globalAlpha = look.dark ? [0.05, 0.08, 0.16, 0.28, 0.42][b] : [0.06, 0.1, 0.24, 0.42, 0.6][b]; g.lineWidth = 0.5 + b * 0.22; g.beginPath();
      for (const [i, j] of links) { if (clamp(Math.floor((1 - (P[i][3] + P[j][3]) / 2) * 2.5), 0, 4) !== b) continue; g.moveTo(P[i][0] * R, P[i][1] * R); g.lineTo(P[j][0] * R, P[j][1] * R); }
      g.stroke();
    }
    const order = P.map((_, i) => i).sort((a, b) => P[b][3] - P[a][3]);
    for (const i of order) {
      const p = P[i], near = (1 - p[3]) / 2, tw = 0.8 + 0.2 * Math.sin(t * 2 + i), d = R * p[2] * (look.dark ? 0.05 + near * 0.13 : 0.022 + near * 0.05) * (light ? 1.25 : 1) * (i % 9 === 0 ? 1.55 : 1);
      g.globalAlpha = (look.dark ? 0.12 + near * 0.88 : 0.1 + near ** 1.3 * 0.9) * tw; g.drawImage(beads[i % 9 === 0 ? 0 : i % 3 === 0 ? 2 : 1], p[0] * R - d / 2, p[1] * R - d / 2, d, d);
    }
    // Arcs of light that jump from point to point above the surface
    for (const arc of arcs) {
      if (arc.at < 0) continue;
      const A = nodes[arc.a], B = nodes[arc.b], om = Math.acos(clamp(dot(A, B), -1, 1)), so = Math.sin(om) || 1;
      const at = (u: number) => { const k = Math.sin((1 - u) * om) / so, m = Math.sin(u * om) / so, up = 1 + 0.3 * Math.sin(u * Math.PI); return project([(A[0] * k + B[0] * m) * up, (A[1] * k + B[1] * m) * up, (A[2] * k + B[2] * m) * up], yaw, pitch); };
      g.strokeStyle = look.arc[arc.k];
      for (let k = 0; k < 14; k++) { const u = arc.at * 1.5 - k * 0.036, v = u - 0.038; if (v < 0 || u > 1) continue; const p = at(u), q = at(v); g.globalAlpha = (1 - k / 14) * (p[3] > 0.15 ? 0.16 : 0.95); g.lineWidth = (2.6 - k * 0.13) * p[2] * Math.max(1, R / 150); g.beginPath(); g.moveTo(p[0] * R, p[1] * R); g.lineTo(q[0] * R, q[1] * R); g.stroke(); }
    }
    for (let i = 0; i < 3; i++) { ring(g, i, false); ring(f, i, true); }
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (fps === 30 && now - last < 28) return;
    if (fps === 60 && ++count > 20) { slow += now - last > 24 ? 1 : 0; if (count > 80) { if (slow > 30) fps = 30; count = slow = 0; } } // can't keep up: a steady 30 looks calmer than a jumpy 45
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
    if (!held) { vy += (spin * Math.sign(vy || 1) - vy) * Math.min(1, dt * 1.5); yaw += vy * dt; vp += ((0.3 + scroll * 0.5 - pitch) * 14 - vp * 6) * dt; pitch += vp * dt; }
    for (const a of arcs) { a.at += dt * 0.62; if (a.at > 1.05) { a.at = -Math.random() * 0.6; pick(a); } }
    sx += (hx - sx) * Math.min(1, dt * 6); sy += (hy - sy) * Math.min(1, dt * 6);
    // A slow figure of eight keeps the depth visible with no mouse at all; a mouse or a finger adds to it.
    onTilt(Math.sin(t * 1.5) * 4 - sy * 8 + scroll * 14 + (pitch - 0.3) * -9, Math.sin(t * 0.75) * 9 + sx * 11 + clamp(vy - spin, -4, 4) * 2.2);
    draw();
  }
  const run = () => { const go = seen && !document.hidden && !still; if (go && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } else if (!go && raf) { cancelAnimationFrame(raf); raf = 0; } };
  const onScroll = () => { scroll = clamp(scrollY / 700, 0, 1); };
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }), ro = new ResizeObserver(size), mo = new MutationObserver(theme);
  theme(); size(); io.observe(box); ro.observe(box); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  addEventListener("scroll", onScroll, { passive: true }); document.addEventListener("visibilitychange", run); run();
  return {
    get yaw() { return yaw; },
    drag(dx, dy) { held = true; yaw += dx / R; pitch = clamp(pitch - dy / (R * 1.6), -0.7, 1.2); vy = vy * 0.6 + clamp((dx / R) * 60, -11, 11) * 0.4; if (still) draw(); },
    release() { held = false; },
    hover(x, y) { hx = x; hy = y; },
    stop() { cancelAnimationFrame(raf); raf = 0; seen = false; io.disconnect(); ro.disconnect(); mo.disconnect(); removeEventListener("scroll", onScroll); document.removeEventListener("visibilitychange", run); },
  };
}
