/**
 * Optional personal CORS proxy for Moodle sites that block browser calls.
 * Deploy to your own Cloudflare Workers account (free tier is enough), then paste
 * the worker URL into Havruta → Settings → Personal Moodle proxy URL.
 *
 * Security: only forwards to hosts listed in ALLOWED_HOSTS (comma-separated env var),
 * only to Moodle web-service paths, and never stores anything.
 */
const PATHS = new Set(["/login/token.php", "/webservice/rest/server.php", "/webservice/upload.php", "/lib/ajax/service-nologin.php"]);
// Files, by token only (the token comes in the POST body, so it is not in the address).
const FILES = "/webservice/pluginfile.php/";
const allowedPath = (p) => PATHS.has(p) || (p.startsWith(FILES) && !/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(p) && !p.includes("\\"));

export default {
  async fetch(request, env) {
    const cors = {
      "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

    const url = new URL(request.url);
    const target = url.searchParams.get("target");
    const path = url.searchParams.get("path");
    if (!target || !path || !allowedPath(path.split("?")[0])) return new Response("Bad request", { status: 400, headers: cors });

    const host = new URL(target).hostname;
    const allowed = (env.ALLOWED_HOSTS || "").split(",").map((h) => h.trim()).filter(Boolean);
    if (!allowed.includes(host)) return new Response("Host not allowed", { status: 403, headers: cors });

    const upstream = await fetch(`${target.replace(/\/+$/, "")}${path}`, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") || "application/x-www-form-urlencoded" },
      body: request.body,
    });
    const res = new Response(upstream.body, upstream);
    res.headers.set("cache-control", "no-store");
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
};
