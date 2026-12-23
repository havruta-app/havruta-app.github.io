// Packs extension/ into two store-ready zips from the same source files:
//   public/havruta-extension.zip          Chrome, Edge, Brave (load unpacked, Edge Add-ons)
//   public/havruta-extension-firefox.zip  Firefox (AMO), desktop and Android
// Localhost entries (used only for local development and tests) are removed from both.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";

const isDev = (p) => /^http:\/\/(localhost|127\.0\.0\.1)\//.test(p);

/** The manifest for one browser family, from the shared source manifest. */
export function manifestFor(src, target) {
  const mf = structuredClone(src);
  mf.host_permissions = (mf.host_permissions ?? []).filter((p) => !isDev(p));
  if (!mf.host_permissions.length) delete mf.host_permissions;
  for (const cs of mf.content_scripts ?? []) cs.matches = cs.matches.filter((m) => !isDev(m));
  if (target === "chromium") {
    // Chromium runs a service worker and warns about Firefox-only keys.
    mf.background = { service_worker: mf.background.service_worker, type: mf.background.type };
    delete mf.browser_specific_settings;
  } else {
    // Firefox runs background scripts (an event page) and does not know minimum_chrome_version.
    mf.background = { scripts: mf.background.scripts, type: mf.background.type };
    delete mf.minimum_chrome_version;
  }
  return mf;
}

/** The same zip without the `zip` program, which some build servers (Cloudflare Pages) lack. */
export function writeZip(dir, out) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== ".DS_Store")
    .map((f) => join(f.parentPath, f.name)).sort();
  const body = [], index = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(relative(dir, f).split(sep).join("/")), raw = readFileSync(f), data = deflateRawSync(raw);
    const h = Buffer.alloc(26); // version, UTF-8 names, deflate, date (1 Jan 2026), checksum, sizes, name length
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE((46 << 9) | (1 << 5) | 1, 8);
    h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14); // no comment, disk 0, no attributes, where the file starts
    tail.writeUInt32LE(at, 10);
    body.push(Buffer.from("PK\x03\x04"), h, name, data);
    index.push(Buffer.from("PK\x01\x02\x14\0"), h, tail, name);
    at += 30 + name.length + data.length;
  }
  const dirs = Buffer.concat(index), end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4); end.writeUInt16LE(files.length, 6); end.writeUInt32LE(dirs.length, 8); end.writeUInt32LE(at, 12);
  writeFileSync(out, Buffer.concat([...body, dirs, Buffer.from("PK\x05\x06"), end]));
}

function pack(target, out) {
  const dir = mkdtempSync(join(tmpdir(), `havruta-ext-${target}-`));
  cpSync(resolve("extension"), dir, { recursive: true });
  const mf = manifestFor(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")), target);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(mf, null, 2) + "\n");
  rmSync(out, { force: true });
  try { execFileSync("zip", ["-qr", out, ".", "-x", "*.DS_Store"], { cwd: dir }); }
  catch (e) { if (e.code !== "ENOENT") throw e; writeZip(dir, out); }
  rmSync(dir, { recursive: true, force: true });
  console.log(`packed ${out} (v${mf.version}, ${target})`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  pack("chromium", resolve("public/havruta-extension.zip"));
  pack("firefox", resolve("public/havruta-extension-firefox.zip"));
}
