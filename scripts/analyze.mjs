// npm run analyze: production build with a bundle map in stats.html (works on Windows too).
import { spawnSync } from "node:child_process";
const r = spawnSync("npx", ["vite", "build"], { stdio: "inherit", shell: true, env: { ...process.env, ANALYZE: "1" } });
if (!r.status) console.log("\nBundle map: stats.html (open it in a browser)");
process.exit(r.status ?? 1);
