import { defineConfig } from "vite";
import { execSync } from "node:child_process";

// Shown in Settings and in the Moodle check report, so we know which build a user runs.
const sha = process.env.GITHUB_SHA?.slice(0, 7) ?? (() => { try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return "dev"; } })();
const APP_VERSION = `${sha} · ${new Date().toISOString().slice(0, 10)}`;
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { createHash } from "node:crypto";
import type { Plugin, PluginOption } from "vite";
import { visualizer } from "rollup-plugin-visualizer";

/**
 * Content-Security-Policy for the built site (GitHub Pages cannot send headers, so it is a <meta> tag).
 * Scripts: only this site, the inline theme snippet (by hash), Google sign-in and the optional
 * Cloudflare analytics beacon. Network: https and wss anywhere, because each school has its own
 * Moodle and people choose their own relays and AI provider; plain http/ws only to this machine.
 * Not added in dev, where Vite injects scripts of its own.
 */
function csp(): Plugin {
  return {
    name: "havruta-csp",
    apply: "build",
    transformIndexHtml(html) {
      const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${hashes.join(" ")} https://accounts.google.com/gsi/client https://static.cloudflareinsights.com`,
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        "media-src 'self' blob: mediastream:",
        "connect-src 'self' https: wss: http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*",
        "frame-src https:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self' https:",
      ].join("; ");
      return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

export default defineConfig({
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  // npm run dev:phone opens the dev server through a temporary https://*.trycloudflare.com address.
  server: { allowedHosts: [".trycloudflare.com"] },
  plugins: [
    react(),
    csp(),
    // npm run analyze: a map of what is in the bundle (stats.html, not committed).
    ...(process.env.ANALYZE === "1" ? [visualizer(process.env.ANALYZE_JSON ? { filename: process.env.ANALYZE_JSON, template: "raw-data" } : { filename: "stats.html", gzipSize: true, template: "treemap" }) as PluginOption] : []),
    tailwindcss(),
    VitePWA({
      registerType: "prompt", // the app asks before switching to a new version (see src/pwa/update.ts)
      includeAssets: ["favicon.svg", "apple-touch-icon.png", "og-image.png"],
      manifest: {
        name: "חברותא · Havruta",
        short_name: "חברותא",
        description: "כל הקורס במקום אחד, ולומדים יחד: Moodle, תזכורות להגשות, פיד לכל קורס, חדרי לימוד ו-AI.",
        lang: "he",
        dir: "rtl",
        theme_color: "#3557a0",
        background_color: "#f8fafc",
        display: "standalone",
        start_url: ".",
        icons: [
          { src: "favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        // Long-press the home-screen icon (Android, desktop) for these.
        shortcuts: [
          { name: "יומן · Calendar", short_name: "יומן", url: "./#/calendar", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "הוספה מהירה · Quick add", short_name: "הוספה", url: "./#/calendar?quickAdd=1", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "מערכת שעות · Timetable", short_name: "מערכת", url: "./#/schedule", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "טיימר פוקוס · Focus", short_name: "פוקוס", url: "./#/focus", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,json}", "icon-*.png", "apple-touch-icon.png", "**/rubik-{hebrew,latin}-wght-normal-*.woff2"],
        // Never cache Moodle / AI / Graph calls in the SW: they carry tokens.
        // Heavy chunks that only some users need are not part of the first
        // download: they are cached the first time a page uses them.
        globIgnores: ["**/assets/{sdk,dist,Configuration,katex,AdminPage,pdf,eruda}-*.js", "**/assets/katex-*.css"],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(m?js|css|woff2)$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "havruta-chunks", expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 60 } },
          },
        ],
        navigateFallback: "index.html",
        importScripts: ["sw-notify.js"],
      },
    }),
  ],
  test: { environment: "node", exclude: ["e2e/**", "node_modules/**", "dist/**"] },
} as any);
