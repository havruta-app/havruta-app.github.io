// npm run dev:phone — open the dev app on a real phone over HTTPS (needed for install, service worker,
// camera/QR, WebRTC and share). Starts Vite on the network and, if possible, a free Cloudflare quick tunnel
// (cloudflared on PATH, else `npx cloudflared`). Prints the address and a QR code to scan.
// No tunnel? It prints the Wi-Fi address instead (plain http: fine for layout, not for PWA features).
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import QRCode from "qrcode";

const PORT = Number(process.env.PORT ?? 5173);
const kids = [];
const stop = () => { for (const k of kids) try { k.kill(); } catch {} process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);

const show = async (label, url) => {
  console.log(`\n📱 ${label}: ${url}\n`);
  console.log(await QRCode.toString(url, { type: "terminal", small: true }));
};

const vite = spawn("npx", ["vite", "--host", "--port", String(PORT), "--strictPort"], { stdio: ["ignore", "pipe", "inherit"], shell: true });
kids.push(vite);
vite.stdout.on("data", (d) => process.stdout.write(d));
await new Promise((ok) => vite.stdout.on("data", (d) => /Local:|ready in/i.test(String(d)) && ok()));

const hasBin = spawnSync(process.platform === "win32" ? "where" : "which", ["cloudflared"]).status === 0;
const [cmd, args] = hasBin ? ["cloudflared", []] : ["npx", ["-y", "cloudflared"]];
const tunnel = spawn(cmd, [...args, "tunnel", "--no-autoupdate", "--url", `http://localhost:${PORT}`], { stdio: ["ignore", "pipe", "pipe"], shell: true });
kids.push(tunnel);
let found = false;
const watch = async (d) => {
  const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (m && !found) { found = true; await show("HTTPS for your phone (any network)", m[0]); console.log("Add ?debug=1 for a phone console, ?demo=stress for long-text tests. Ctrl+C to stop."); }
};
tunnel.stdout.on("data", watch); tunnel.stderr.on("data", watch);

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
setTimeout(async () => {
  if (found) return;
  console.log("\n⚠ No HTTPS tunnel (cloudflared missing or blocked). Install: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/");
  if (lan) await show("Same Wi-Fi only, plain http (layout checks; no install/camera)", `http://${lan}:${PORT}/`);
}, 25000);
tunnel.on("exit", () => { if (!found) console.log("cloudflared stopped."); });
