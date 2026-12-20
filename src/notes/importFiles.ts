/** Turns a picked or folder file into a MyFile record: text for search, pictures from .sdocx. */
import { kindOfFile, MAX_MY_FILE, MAX_TEXT_CHARS, htmlToText, readSdocx, imageMime, type MyFile } from "./myFiles";

export class TooBig extends Error { constructor() { super("TOO_BIG"); } }

export async function toMyFile(file: File, courseId: string, extra: Partial<MyFile> = {}): Promise<MyFile> {
  if (file.size > MAX_MY_FILE) throw new TooBig();
  const kind = kindOfFile(file.name, file.type);
  // Undefined fields (e.g. no previous id) must not override the defaults below.
  extra = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined));
  const rec: MyFile = {
    id: crypto.randomUUID(), courseId, name: file.name, mime: file.type || "application/octet-stream",
    size: file.size, kind, blob: file, source: "import", addedAt: Date.now(), lastModified: file.lastModified, ...extra,
  };
  try {
    if (kind === "text" || kind === "markdown") rec.text = (await file.text()).slice(0, MAX_TEXT_CHARS);
    else if (kind === "html") rec.text = htmlToText(await file.text()).slice(0, MAX_TEXT_CHARS);
    else if (kind === "pdf" || kind === "office") {
      const { extract } = await import("../study/extract");
      const ex = await extract(file, file.name);
      rec.text = ex.pages.map((p) => p.text).join("\n").slice(0, MAX_TEXT_CHARS);
    } else if (kind === "sdocx") {
      const r = await readSdocx(new Uint8Array(await file.arrayBuffer()));
      rec.text = r.text;
      rec.previews = r.images.map((b) => new Blob([b as BlobPart], { type: imageMime(b) }));
    }
  } catch { /* text is only for search; the file itself is kept either way */ }
  return rec;
}
