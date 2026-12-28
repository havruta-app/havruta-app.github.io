import { defineConfig } from "vite";
import { execSync } from "node:child_process";

// Shown in Settings and in the Moodle check report, so we know which build a user runs.
const sha = process.env.GITHUB_SHA?.slice(0, 7) ?? (() => { try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return "dev"; } })();
const APP_VERSION = `${sha} · ${new Date().toISOString().slice(0, 10)}`;
// The release number people see in "What's new" (src/version).
const RELEASE: string = JSON.parse(readFileSync("package.json", "utf8")).version;
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { createHash } from "node:crypto";
import type { Plugin, PluginOption } from "vite";
import { visualizer } from "rollup-plugin-visualizer";
import { readFileSync, readdirSync } from "node:fs";
import { splitDict } from "./tools/i18n-split.mjs";

// Moods of the study partners that have a picture of their own (ui/DuoMoodAvatar.tsx, public/assets/README.txt).
const DUO_ART = readdirSync("public/assets").flatMap((f) => /^havruta-duo-(\w+)\.webp$/.exec(f)?.[1] ?? []);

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
        "frame-src 'self' https:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self' https:",
      ].join("; ");
      return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

/**
 * `he.json?core` / `he.json?rest`: the first screen's texts and all the others, as separate files (tools/i18n-split.mjs).
 * The page's inline script starts downloading the right language at once, instead of after the app has run.
 */
function i18nSplit(): Plugin {
  return {
    name: "havruta-i18n-split",
    enforce: "pre",
    load(id) {
      const m = /^(.*\/i18n\/\w+\.json)\?(core|rest)$/.exec(id);
      if (!m) return;
      this.addWatchFile(m[1]);
      const part = splitDict(JSON.parse(readFileSync(m[1], "utf8")))[m[2] as "core" | "rest"];
      return { code: `export default ${JSON.stringify(part)}`, moduleType: "js" };
    },
    transformIndexHtml(html, ctx) {
      type C = { fileName: string; imports: string[]; viteMetadata?: { importedCss: Set<string> } };
      const chunks = Object.values(ctx.bundle ?? {}).filter((c) => c.type === "chunk"), core: Record<string, string> = {}, rest: Record<string, string> = {};
      for (const c of chunks) {
        const m = /\/i18n\/(\w+)\.json\?(core|rest)$/.exec(c.facadeModuleId ?? "");
        if (m) (m[2] === "core" ? core : rest)[m[1]] = `./${c.fileName}`;
      }
      // What the landing page (first visit) and the home screen (demo) need: asked for at once instead of after the app has started.
      const inPage = new Set([...html.matchAll(/assets\/[^"]+\.js/g)].map((m) => m[0]));
      const files = (c?: C) => (c ? [c.fileName, ...c.imports.filter((f) => !inPage.has(f)), ...(c.viteMetadata?.importedCss ?? [])].map((f) => `./${f}`) : []);
      const byFile = (re: RegExp) => files(chunks.find((c) => re.test(c.facadeModuleId ?? "") || c.moduleIds.some((id) => re.test(id))) as unknown as C);
      const app = [...new Set([...byFile(/\/pages\/Dashboard\.tsx$/), ...byFile(/\/demo\/seed\.ts$/)])];
      return html.replace('"%I18N_CORE%"', JSON.stringify(core)).replace('"%I18N_REST%"', JSON.stringify(rest)).replace('"%LANDING%"', JSON.stringify(byFile(/\/landing\/Landing\.tsx$/))).replace('"%APP%"', JSON.stringify(app)).replace('"%LOCK%"', JSON.stringify(byFile(/\/pages\/LockForm\.tsx$/)));
    },
  };
}

/** Modules of the home screen and of a session's start (see the "home" group below). Nothing here may be needed by the first screen. */
const HOME = [
  "pages/Dashboard", "greeting/\\w+", "sync/(outbox|backoff)", "social/(groups|boardKey|reviewBody|moderationStore|kanban)", "db/snapshot", "cloud/(?!msal|pkce)\\w+", "crypto/(vaultJoin|hash)",
  "components/(PersonalCourses|HiddenCourses|SemesterFolds|RoleBadge|Reminders|CourseColor|look|Modal|syncErrors|Degrees|Tabs|useQuota|Shortcuts|InstallBanner|settle|ModerationUI|FeedbackBubble|StuckHelp|DemoBanner|NavExtras|ProfileAvatar|toSetting|useFocusTrap|CloudNudge|CloudSettings|Briefing)",
  "courses/(arrange|semesterOf|local)", "util/(semester|text)", "moodle/(client|sync|visibility|roles|recordingHosts|recordings|submission|diffEngine)", "grades/(degrees|degreeStore|quota|calc|overview)",
  "pwa/badge", "calendar/look", "ads/(manifest|AdSlot)", "reminders/(index|daily)", "study/srs", "schedule/(cleanup|semesterDates)", "lib/keys", "profile", "usage", "chat/open", "miluim/dossier", "life/hours",
].join("|");

export default defineConfig(({ command }) => ({
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION), __RELEASE__: JSON.stringify(RELEASE), __DUO_ART__: JSON.stringify(DUO_ART) },
  // npm run dev:phone opens the dev server through a temporary https://*.trycloudflare.com address.
  server: { allowedHosts: [".trycloudflare.com"] },
  plugins: [
    react(),
    i18nSplit(), // before csp(), which hashes the inline script this one fills in
    csp(),
    // npm run analyze: a map of what is in the bundle (stats.html, not committed).
    ...(process.env.ANALYZE === "1" ? [visualizer(process.env.ANALYZE_JSON ? { filename: process.env.ANALYZE_JSON, template: "raw-data" } : { filename: "stats.html", gzipSize: true, template: "treemap" }) as PluginOption] : []),
    tailwindcss(),
    VitePWA({
      registerType: "prompt", // the app asks before switching to a new version (see src/pwa/update.ts)
      includeAssets: ["favicon.svg", "apple-touch-icon.png", "og-image.jpg"],
      manifest: {
        name: "חברותא · Havruta",
        short_name: "חברותא",
        description: "כל הקורס במקום אחד, ולומדים יחד: Moodle, תזכורות להגשות, פיד לכל קורס, חדרי לימוד ו-AI.",
        lang: "he",
        dir: "rtl",
        theme_color: "#0f2142",
        background_color: "#f3f5f9",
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
        clientsClaim: true, // from the first visit on: a screen that wasn't opened yet also opens with no network
        globPatterns: ["**/*.{js,css,html,svg,json}", "icon-*.png", "apple-touch-icon.png", "**/rubik-{hebrew,latin}-wght-normal-*.woff2", "**/ibm-plex-sans-hebrew-*.woff2"],
        // Never cache Moodle / AI / Graph calls in the SW: they carry tokens.
        // Heavy chunks that only some users need are not part of the first
        // download: they are cached the first time a page uses them.
        globIgnores: ["**/assets/{sdk,dist,Configuration,katex,AdminPage,pdf,eruda}-*.js", "**/assets/katex-*.css", "campus-packs/**", "404.html", "tools/**", "whats-new/**"],
        runtimeCaching: [
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes("/tools/"), handler: "NetworkFirst", options: { cacheName: "havruta-tools", expiration: { maxEntries: 30 } } },
          {
            // The mascot pictures: kept once seen, refreshed quietly. Not part of the first download.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/havruta-[a-z0-9-]+\.webp$/.test(url.pathname),
            handler: "StaleWhileRevalidate",
            options: { cacheName: "havruta-pictures", expiration: { maxEntries: 5 } },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(m?js|css|woff2)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "havruta-chunks", expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 60 },
              // Some hosts answer with the home page for a missing file: never keep that as code, nor use one kept earlier.
              plugins: [{
                cacheWillUpdate: async ({ response }) => (response.status === 200 && !(response.headers.get("content-type") ?? "").includes("text/html") ? response : null),
                cachedResponseWillBeUsed: async ({ cachedResponse }) => ((cachedResponse?.headers.get("content-type") ?? "").includes("text/html") ? null : cachedResponse),
              }],
            },
          },
        ],
        navigateFallback: "index.html",
        navigateFallbackDenylist: [/\/tools\//], // public pages for visitors from a search: always from the network
        importScripts: ["sw-notify.js?v=3"], // raise the number when that file changes: browsers may keep the old one for minutes,
      },
    }),
  ],
  // The same Dexie, built for today's browsers and already minified: half the size of the default build.
  resolve: { alias: command === "build" ? [{ find: /^dexie$/, replacement: "dexie/dist/modern/dexie.min.mjs" }] : [] },
  build: {
    rolldownOptions: {
      output: {
        // React, Dexie and i18next change rarely: in a file of their own, an update of the app does not download them again.
        codeSplitting: { includeDependenciesRecursively: false, groups: [{ name: "vendor", test: /node_modules[\\/](react|react-dom|scheduler|dexie|dexie-react-hooks|i18next|react-i18next)[\\/]/ },
          // Small pieces both the first screen and the pages use: one file instead of ten requests.
          { name: "base", test: /vite[\\/]preload-helper|src[\\/](i18n[\\/]index|demo[\\/]mode|db[\\/]db|grades[\\/]mergeDegree|crypto[\\/]vault|lib[\\/]safe|components[\\/]ui[\\/](palette|AppIcons)|components[\\/]fx|mail[\\/]codes|usageLazy|planner[\\/]focusRun)\.tsx?$/ },
          // The home screen and what every open session starts right after it: one file instead of about 60 small ones that wait for each other.
          { name: "home", test: new RegExp(`src[\\\\/](${HOME})\\.(tsx?|css)$`) },
        ] },
      },
    },
  },
  test: { environment: "node", exclude: ["e2e/**", "node_modules/**", "dist/**"] },
}) as any);
