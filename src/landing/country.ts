/**
 * The map of the opening screen: the shape of the country as a tilted slab, with a pin for every institution.
 * Real 3D on a plain 2D canvas, like orbit.ts: no map library, no tiles, nothing is asked from any server.
 * The shape and the places are in places.json, in kilometres (made by tools/campus-map/country.py).
 */
export interface Pin { id: string; x: number; y: number; ready: boolean; name: string; sites: [x: number, y: number, name: string][] }
export interface Group { x: number; y: number; pins: Pin[] }

const HOME_PITCH = 0.78, MAX = 15, TAU = Math.PI * 2;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Pins closer than `km` stand as one, with a number. The same pins always give the same groups. */
export function grouped(pins: Pin[], km: number): Group[] {
  const out: Group[] = [];
  for (const p of pins) {
    let best: Group | undefined, near = km;
    for (const g of out) { const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < near) { near = d; best = g; } }
    if (!best) { out.push({ x: p.x, y: p.y, pins: [p] }); continue; }
    const n = best.pins.push(p); best.x += (p.x - best.x) / n; best.y += (p.y - best.y) / n;
  }
  return out;
}
/** Kilometres to a flat turned and tilted plane, and back (the lens is added when drawing). */
export const tilt = (x: number, y: number, yaw: number, pitch: number): [number, number] => [x * Math.cos(yaw) - y * Math.sin(yaw), (x * Math.sin(yaw) + y * Math.cos(yaw)) * Math.cos(pitch)];
export function untilt(u: number, v: number, yaw: number, pitch: number): [number, number] { const w = v / Math.cos(pitch); return [u * Math.cos(yaw) + w * Math.sin(yaw), w * Math.cos(yaw) - u * Math.sin(yaw)]; }

const DARK = { dark: true, land: ["#2a5fc4", "#1b3a86", "#1a2563"], side: ["#0b1740", "#3f86e8"], edge: "#8fd0ff", dot: "#bfe3ff", water: "#071233", shore: "#4cc6ff", gold: ["#ffe08a", "#f5b82e", "#b87a00"], blue: ["#c4eaff", "#38bdf8", "#1273b8"], many: ["#ffffff", "#e6efff", "#9fb6e0"], onMany: "#0a162e", text: "#f4f7fc", halo: "rgba(5,10,24,.88)", plate: "#f4f7fc", onPlate: "#0a162e", glow: "rgba(70,150,255,.34)" };
const LIGHT = { dark: false, land: ["#ffffff", "#e6f0ff", "#cfe0fd"], side: ["#6f97e6", "#b9d0fa"], edge: "#2563eb", dot: "#3b74e8", water: "#a9cdfb", shore: "#2563eb", gold: ["#ffe7a6", "#f5b019", "#b56a00"], blue: ["#bfdbfe", "#2f7bf0", "#1746a8"], many: ["#2a4a86", "#13294b", "#07142c"], onMany: "#ffffff", text: "#0a162e", halo: "rgba(255,255,255,.94)", plate: "#0a162e", onPlate: "#ffffff", glow: "rgba(58,120,240,.26)" };

export interface Country {
  show(pins: Pin[], lit: Set<string> | null, chosen: string | null): void;
  /** Look at these places, or at the whole country. */
  look(places: { x: number; y: number }[] | null): void;
  zoomBy(f: number, x?: number, y?: number): void;
  turn(dx: number, dy: number): void;
  spin(a: number): void;
  pan(dx: number, dy: number): void;
  release(): void;
  at(x: number, y: number): Group | null;
  hover(x: number, y: number): boolean;
  stop(): void;
}

export function startCountry(canvas: HTMLCanvasElement, map: { outline: number[]; water: number[][] }, still: boolean, onZoom: (zoomed: boolean) => void): Country {
  const g = canvas.getContext("2d")!, xs = map.outline.filter((_, i) => !(i % 2)), ys = map.outline.filter((_, i) => i % 2);
  const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let w = 0, h = 0, dpr = 1, far = 900, k0 = 1, look = DARK, font = "sans-serif", rtl = false, raf = 0, last = 0, t = 0, seen = true, held = false, touched = false, wasZoomed = false;
  let home = { x: 0, y: 0, z: 1, yaw: -0.5, p: HOME_PITCH };
  let cam = { ...home }, to = { ...home };
  let pins: Pin[] = [], lit: Set<string> | null = null, chosen: string | null = null, groups: Group[] = [], groupsAt = 0, over: Group | null = null;
  let heads: { x: number; y: number; r: number; g: Group }[] = [];

  /** Kilometres and height (in pixels) to the screen, through a lens: what is nearer is a little bigger. */
  const K = () => k0 * cam.z;
  function place(x: number, y: number, up = 0): [number, number, number] {
    const [u, v] = tilt(x - cam.x, y - cam.y, cam.yaw, cam.p), k = K(), near = Math.tan(cam.p) * v * k, s = far / (far - clamp(near, -far, far * 0.55));
    return [w / 2 + u * k * s, h / 2 + (v * k - up * Math.sin(cam.p)) * s, s];
  }
  const trace = (pts: number[], up: number) => { g.beginPath(); for (let i = 0; i < pts.length; i += 2) { const p = place(pts[i], pts[i + 1], up); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); } g.closePath(); };

  function regroup() { groups = grouped(pins.filter((p) => p.id !== chosen && (!lit || lit.has(p.id))), (w < 480 ? 30 : 34) / K()); groupsAt = cam.z; }

  function pinShape(x: number, y: number, gx: number, gy: number, r: number, c: string[]) {
    // A round head that narrows to its point on the ground
    const a = Math.atan2(gy - y, gx - x);
    g.beginPath(); g.arc(x, y, r, a + 0.95, a - 0.95 + TAU); g.quadraticCurveTo(x + Math.cos(a - 0.3) * r * 1.25, y + Math.sin(a - 0.3) * r * 1.25, gx, gy); g.quadraticCurveTo(x + Math.cos(a + 0.3) * r * 1.25, y + Math.sin(a + 0.3) * r * 1.25, x + Math.cos(a + 0.95) * r, y + Math.sin(a + 0.95) * r); g.closePath();
    const f = g.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r * 1.5); f.addColorStop(0, c[0]); f.addColorStop(0.5, c[1]); f.addColorStop(1, c[2]);
    g.fillStyle = f; g.fill(); g.lineWidth = 1; g.strokeStyle = look.dark ? "rgba(255,255,255,.5)" : "rgba(255,255,255,.9)"; g.stroke();
  }

  function draw() {
    if (!w) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.globalAlpha = 1; g.direction = rtl ? "rtl" : "ltr"; g.lineJoin = "round";
    const mid = place(0, 0), halo = g.createRadialGradient(mid[0], mid[1], 0, mid[0], mid[1], h * 0.62 * cam.z ** 0.3);
    halo.addColorStop(0, look.glow); halo.addColorStop(1, "rgba(80,120,255,0)"); g.fillStyle = halo; g.fillRect(0, 0, w, h);
    // The slab: its edge in layers, then the face
    const deep = w < 480 ? 13 : 18;
    for (let i = deep; i > 0; i -= 2) { trace(map.outline, -i); g.fillStyle = i > deep - 2 ? look.side[1] : look.side[0]; g.globalAlpha = i > deep - 2 ? 0.55 : 1; g.fill(); }
    g.globalAlpha = 1; trace(map.outline, 0);
    const face = g.createLinearGradient(0, 0, w * 0.3, h); look.land.forEach((c, i) => face.addColorStop(i / 2, c));
    g.fillStyle = face; g.fill();
    g.save(); g.clip();
    // Dots of light on the face, always about the same distance apart, with a slow wave through them
    let gap = 11 / k0; while (gap * K() > 19) gap /= 2;
    const reach = Math.hypot(w, h / Math.cos(cam.p)) / 2 / K() * 1.35, x0 = Math.max(box[0], cam.x - reach), x1 = Math.min(box[1], cam.x + reach), y0 = Math.max(box[2], cam.y - reach), y1 = Math.min(box[3], cam.y + reach);
    g.fillStyle = look.dot;
    for (let y = Math.ceil(y0 / gap) * gap; y < y1; y += gap) for (let x = Math.ceil(x0 / gap) * gap; x < x1; x += gap) {
      const p = place(x, y); if (p[0] < -4 || p[0] > w + 4 || p[1] < -4 || p[1] > h + 4) continue;
      const lift = Math.max(0, Math.sin((x * 0.4 + y) * 0.022 / cam.z ** 0.4 * 1.6 - t * 1.1)) ** 6;
      g.globalAlpha = (look.dark ? 0.2 : 0.17) + lift * 0.55; const d = (1.3 + lift * 0.9) * p[2]; g.fillRect(p[0] - d / 2, p[1] - d / 2, d, d);
    }
    g.globalAlpha = 1;
    for (const l of map.water) { trace(l, 0); g.fillStyle = look.water; g.fill(); g.strokeStyle = look.shore; g.globalAlpha = 0.65; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1; }
    g.restore();
    trace(map.outline, 0); g.strokeStyle = look.edge; g.lineWidth = 1.5; g.globalAlpha = look.dark ? 0.95 : 0.8; g.stroke(); g.globalAlpha = 1;

    // Every campus is a small mark on the ground
    const one = pins.find((p) => p.id === chosen);
    for (const p of pins) for (const s of p.sites) { const q = place(s[0], s[1]); g.globalAlpha = !lit || lit.has(p.id) ? 0.75 : 0.25; g.fillStyle = p.ready ? look.gold[1] : look.blue[1]; g.beginPath(); g.ellipse(q[0], q[1], 2.1 * q[2], 1.5 * q[2], 0, 0, TAU); g.fill(); }
    g.globalAlpha = 1;
    if (Math.abs(groupsAt / cam.z - 1) > 0.04) regroup();
    heads = [];
    const boxes: [number, number, number, number][] = [], free = (b: [number, number, number, number]) => b[0] > 2 && b[2] < w - 2 && b[3] < h - 2 && !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    const items = groups.map((c) => ({ c, q: place(c.x, c.y) })).filter(({ q }) => q[0] > -30 && q[0] < w + 30 && q[1] > -30 && q[1] < h + 60).sort((a, b) => a.q[1] - b.q[1]);
    const drawn = items.map(({ c, q }, i) => {
      const n = c.pins.length, r = (n > 1 ? clamp(11 + Math.sqrt(n) * 1.9, 13, 19) : 8.5) * (c === over ? 1.14 : 1), hover = still ? 0 : Math.sin(t * 1.6 + i * 0.9) * 1.2, up = (n > 1 ? 34 : 27) + hover, hx = q[0], hy = q[1] - up;
      g.fillStyle = look.dark ? "rgba(0,0,0,.4)" : "rgba(19,41,75,.22)"; g.beginPath(); g.ellipse(q[0], q[1], r * 0.6, r * 0.26, 0, 0, TAU); g.fill();
      pinShape(hx, hy, q[0], q[1], r, n > 1 ? look.many : c.pins[0].ready ? look.gold : look.blue);
      if (n > 1) { g.fillStyle = look.onMany; g.font = `700 ${Math.round(r * 0.92)}px ${font}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), hx, hy + 0.5); if (c.pins.some((p) => p.ready)) { g.strokeStyle = look.gold[1]; g.lineWidth = 2; g.beginPath(); g.arc(hx, hy, r - 2.2, 0, TAU); g.stroke(); } }
      else { g.fillStyle = "#fff"; g.beginPath(); g.arc(hx, hy, r * 0.36, 0, TAU); g.fill(); }
      heads.push({ x: hx, y: hy, r, g: c }); boxes.push([hx - r, hy - r, hx + r, q[1]]);
      return { c, q };
    });
    if (one) chosenPin(one, boxes, free);
    // Names, wherever there is room for them
    g.font = `600 ${w < 480 ? 11 : 12}px ${font}`; g.textAlign = "center"; g.textBaseline = "top";
    for (const { c, q } of [...drawn].sort((a, b) => +(b.c === over) - +(a.c === over) || +b.c.pins[0].ready - +a.c.pins[0].ready)) {
      if (c.pins.length > 1) continue;
      const half = g.measureText(c.pins[0].name).width / 2 + 3, b: [number, number, number, number] = [q[0] - half, q[1] + 3, q[0] + half, q[1] + 18];
      if (!free(b)) continue; boxes.push(b); label(c.pins[0].name, q[0], q[1] + 4);
    }
  }
  function label(s: string, x: number, y: number) { g.strokeStyle = look.halo; g.lineWidth = 3.5; g.strokeText(s, x, y); g.fillStyle = look.text; g.fillText(s, x, y); }

  /** The institution that was chosen: large, with light running to its other campuses. */
  function chosenPin(p: Pin, boxes: [number, number, number, number][], free: (b: [number, number, number, number]) => boolean) {
    const c = p.ready ? look.gold : look.blue, A = p.sites[0], q = place(A[0], A[1]);
    for (const s of p.sites.slice(1)) {
      const b = place(s[0], s[1]), arch = Math.min(70, Math.hypot(b[0] - q[0], b[1] - q[1]) * 0.35), mx = (q[0] + b[0]) / 2, my = Math.min(q[1], b[1]) - arch;
      g.strokeStyle = c[1]; g.lineWidth = 2; g.globalAlpha = 0.9; g.setLineDash([5, 5]); g.lineDashOffset = -t * 16; g.beginPath(); g.moveTo(q[0], q[1]); g.quadraticCurveTo(mx, my, b[0], b[1]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      pinShape(b[0], b[1] - 16, b[0], b[1], 6, c); boxes.push([b[0] - 7, b[1] - 23, b[0] + 7, b[1]]);
    }
    if (!still) for (const o of [0, 0.5]) { const f = (t * 0.55 + o) % 1; g.globalAlpha = 1 - f; g.strokeStyle = c[1]; g.lineWidth = 2; g.beginPath(); g.ellipse(q[0], q[1], 8 + f * 26, (8 + f * 26) * 0.45, 0, 0, TAU); g.stroke(); }
    g.globalAlpha = 1; pinShape(q[0], q[1] - 40, q[0], q[1], 14, c); g.fillStyle = "#fff"; g.beginPath(); g.arc(q[0], q[1] - 40, 5, 0, TAU); g.fill();
    heads.push({ x: q[0], y: q[1] - 40, r: 14, g: { x: A[0], y: A[1], pins: [p] } }); boxes.push([q[0] - 14, q[1] - 54, q[0] + 14, q[1]]);
    g.font = `700 13px ${font}`; g.textAlign = "center"; g.textBaseline = "middle";
    const half = Math.min(w / 2 - 6, g.measureText(p.name).width / 2 + 10), x = clamp(q[0], half + 4, w - half - 4), y = q[1] - 72 > 6 ? q[1] - 70 : q[1] + 18;
    g.fillStyle = look.plate; g.beginPath(); g.roundRect(x - half, y - 12, half * 2, 24, 8); g.fill(); g.fillStyle = look.onPlate; g.fillText(p.name, x, y + 1, half * 2 - 12); boxes.push([x - half, y - 12, x + half, y + 12]);
    g.font = `600 11px ${font}`; g.textBaseline = "top";
    for (const s of p.sites.slice(1)) { const b = place(s[0], s[1]), m = g.measureText(s[2]).width / 2 + 3, r: [number, number, number, number] = [b[0] - m, b[1] + 3, b[0] + m, b[1] + 17]; if (free(r)) { boxes.push(r); label(s[2], b[0], b[1] + 4); } }
  }

  function frame(now: number) {
    raf = 0;
    const dt = clamp((now - last) / 1000, 0, 0.05) || 0.016; last = now;
    if (!still) t += dt;
    const e = still ? 1 : 1 - Math.exp(-dt * (held ? 26 : 5.5));
    // Until someone touches it, it sways a little, so that it is seen to be solid.
    const sway = still || touched ? 0 : Math.sin(t * 0.55) * 0.17;
    const goal = { ...to, yaw: to.yaw + sway }; let moving = 0;
    for (const f of ["x", "y", "yaw", "p"] as const) { const d = goal[f] - cam[f]; cam[f] += d * e; moving += Math.abs(d) * (f === "x" || f === "y" ? K() : 200); }
    const dz = Math.log(goal.z / cam.z); cam.z *= Math.exp(dz * e); moving += Math.abs(dz) * 200;
    draw();
    const zoomed = to.z > 1.3; if (zoomed !== wasZoomed) { wasZoomed = zoomed; onZoom(zoomed); }
    if (!still || moving > 0.5) wake();
  }
  const wake = () => { if (!raf && seen && !document.hidden) { if (performance.now() - last > 200) last = performance.now(); raf = requestAnimationFrame(frame); } };
  const theme = () => { look = document.documentElement.classList.contains("dark") ? DARK : LIGHT; wake(); };
  const size = () => {
    const W = canvas.clientWidth, H = canvas.clientHeight; if (!W || !H || (W === w && H === h)) return;
    w = W; h = H; dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const css = getComputedStyle(canvas); font = css.fontFamily; rtl = css.direction === "rtl";
    // The whole country inside the frame, with room above for the pins
    const yaw = w > h * 1.15 ? -0.72 : w < 480 ? -0.3 : -0.5, u: number[] = [], v: number[] = [];
    for (let i = 0; i < xs.length; i++) { const p = tilt(xs[i], ys[i], yaw, HOME_PITCH); u.push(p[0]); v.push(p[1]); }
    // The lens makes the near end bigger, so the fit is measured through it, a few times over
    far = Math.max(w, h) * 1.9; k0 = 1; let mu = 0, mv = 0;
    for (let n = 0; n < 12; n++) {
      const X: number[] = [], Y: number[] = [];
      for (let i = 0; i < u.length; i++) { const p = (v[i] - mv) * k0, s = far / (far - clamp(Math.tan(HOME_PITCH) * p, -far, far * 0.55)); X.push((u[i] - mu) * k0 * s); Y.push(p * s); }
      const a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), d = Math.max(...Y);
      mu += (a + b) / 2 / k0; mv += ((c + d) / 2 - 14) / k0; k0 *= 0.5 + 0.5 * Math.min((w - 56) / (b - a), (h - 112) / (d - c));
    }
    const [x, y] = untilt(mu, mv, yaw, HOME_PITCH), atHome = to.z === 1 && !chosen;
    home = { x, y, z: 1, yaw, p: HOME_PITCH };
    if (atHome) { to = { ...home }; cam = { ...home }; }
    regroup(); wake();
  };
  const shift = (dx: number, dy: number) => { const [x, y] = untilt(dx / (k0 * to.z), dy / (k0 * to.z), cam.yaw, cam.p); to.x = clamp(to.x - x, box[0], box[1]); to.y = clamp(to.y - y, box[2], box[3]); };
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }), ro = new ResizeObserver(size), mo = new MutationObserver(theme);
  const shown = () => wake();
  theme(); size(); io.observe(canvas); ro.observe(canvas); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); document.addEventListener("visibilitychange", shown);
  void document.fonts?.ready.then(wake);

  return {
    show(p, l, c) { pins = p; lit = l; chosen = c; over = null; regroup(); wake(); },
    look(places) {
      touched = true;
      if (!places?.length) { to = { ...home, yaw: home.yaw + Math.round((cam.yaw - home.yaw) / TAU) * TAU }; return wake(); }
      const at = places.map((p) => tilt(p.x, p.y, to.yaw, HOME_PITCH)), u = at.map((p) => p[0]), v = at.map((p) => p[1]), a = Math.min(...u), b = Math.max(...u), c = Math.min(...v), d = Math.max(...v);
      const z = clamp(Math.min((w * 0.62) / Math.max(b - a, 0.1), (h * 0.5) / Math.max(d - c, 0.1)) / k0, 1, places.length > 1 ? MAX : 4.5);
      const [x, y] = untilt((a + b) / 2, (c + d) / 2 - 22 / (k0 * z), to.yaw, HOME_PITCH);
      to = { x, y, z, yaw: to.yaw, p: HOME_PITCH }; wake();
    },
    zoomBy(f, x = w / 2, y = h / 2) {
      touched = true; const z = clamp(to.z * f, 1, MAX), by = z / to.z;
      if (z === 1) { to = { ...home, yaw: to.yaw, x: home.x, y: home.y }; return wake(); }
      const dx = x - w / 2, dy = y - h / 2; to.z = z; shift(dx * (1 - by), dy * (1 - by)); wake();
    },
    turn(dx, dy) { touched = held = true; to.yaw += dx / (w * 0.32); to.p = clamp(to.p - dy / 260, 0.35, 1.12); wake(); },
    spin(a) { touched = held = true; to.yaw += a; wake(); },
    pan(dx, dy) { touched = held = true; shift(dx, dy); wake(); },
    release() { held = false; },
    at(x, y) { let best: Group | null = null, near = 24; for (const c of heads) { const d = Math.max(0, Math.hypot(c.x - x, c.y + c.r * 0.6 - y) - c.r); if (d < near) { near = d; best = c.g; } } return near < 14 ? best : null; },
    hover(x, y) { const c = this.at(x, y); if (c !== over) { over = c; wake(); } return !!c; },
    stop() { cancelAnimationFrame(raf); raf = 0; seen = false; io.disconnect(); ro.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", shown); },
  };
}
