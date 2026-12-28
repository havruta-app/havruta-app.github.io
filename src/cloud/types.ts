import type { Attachment } from "../db/db";

export type ProviderId = "onedrive" | "gdrive" | "dropbox" | "folder";

export interface CloudFile<T> { data: T; etag: string }

/** Thrown when the remote file changed since we read it (optimistic concurrency). */
export class CloudConflict extends Error {
  constructor() { super("CONFLICT"); }
}

export class CloudNotConfigured extends Error {
  constructor(public provider: ProviderId) { super("NOT_CONFIGURED"); }
}

/** One file or folder under Havruta/Notebooks. `id`: stays when it is moved. `ver`: changes with the content only. */
export interface PlaceNode { path: string; id: string; dir?: boolean; size: number; mod: number; ver?: string; /** Which note or file of Havruta's it is, where a file can carry such a mark. */ tag?: string }
/** The notebooks in the cloud as real folders and files (notes/cloudPlaces.ts). Paths start inside Havruta/Notebooks; "" is that folder. */
export interface CloudPlace {
  /** Only what Havruta made can be seen there (Google Drive), so a file nobody knows is one of its own. */ own?: true;
  tree(): Promise<PlaceNode[]>;
  /** The file as it is now. */ look(n: PlaceNode): Promise<PlaceNode | null>;
  blob(n: PlaceNode): Promise<Blob>;
  /** null: another device wrote it a moment ago. */ upload(parent: PlaceNode | null, name: string, data: Blob, old?: PlaceNode, tag?: string): Promise<PlaceNode | null>;
  folder(parent: PlaceNode | null, name: string): Promise<PlaceNode>;
  move(n: PlaceNode, parent: PlaceNode | null, name: string): Promise<PlaceNode>;
  /** Writes on a file which note it is. */ mark?(n: PlaceNode, tag: string): Promise<void>;
  /** A file that was deleted in Havruta: to the cloud's own trash, where it can still be found for a while. */ trash(n: PlaceNode): Promise<void>;
  /** Takes an empty folder away, to the trash too. false: there is something in it. */ drop(n: PlaceNode): Promise<boolean>;
}
/** One PDF in the cloud. `rev` changes with its content. */
export interface CloudPdf { path: string; ref: string; rev: string; size: number; mod: number }

/**
 * A place the user chooses for backups and saved summaries.
 * Every provider works from the browser alone: OAuth with PKCE or the
 * token flow (no client secret), or the File System Access API.
 */
export interface CloudProvider {
  id: ProviderId;
  /** Display name (brand names are the same in every language). */
  name: string;
  /** Configured by the site owner (client ID) and supported by this browser. */
  available(): Promise<boolean>;
  /** Account label when connected, else null. Never opens a window. */
  connected(): Promise<string | null>;
  /** Interactive sign-in / folder pick. Call from a click. Returns the account label. */
  connect(): Promise<string>;
  disconnect(): Promise<void>;
  /** Signs out on this device only, where `disconnect` also takes the permission back everywhere. */
  forget?(): Promise<void>;
  /** Can sync now without any window or prompt (used for background auto-sync). */
  silentReady(): Promise<boolean>;
  /** From a click: gets the access again when it is over, with a small window. Does nothing when it still works. */
  renew?(): Promise<void>;
  read<T>(name: string): Promise<CloudFile<T> | null>;
  /** Write JSON. When etag is given and the remote changed, throws CloudConflict. */
  write(name: string, data: unknown, etag?: string): Promise<void>;
  /** Deletes one of the backup files. False: there was none. */
  remove?(name: string): Promise<boolean>;
  /** Save a user-visible text file under summaries/. */
  saveText(fileName: string, text: string): Promise<void>;
  /** The student's own files (cloud/files.ts): one binary file each, by a name of ours. getFile gives null when there is none. */
  putFile?(name: string, data: Blob): Promise<void>;
  getFile?(name: string): Promise<Blob | null>;
  removeFile?(name: string): Promise<void>;
  /** The student's PDFs as real files (cloud/pdfs.ts), in summaries/<course>/. `path` is "<course>/<name>.pdf"; `ref` is a file that is there already. */
  listPdfs?(): Promise<CloudPdf[]>;
  putPdf?(path: string, data: Blob, ref?: string): Promise<CloudPdf>;
  getPdf?(ref: string): Promise<Blob | null>;
  /** The notebooks as real folders and files, both ways (notes/cloudBooks.ts). */
  books?(): Promise<CloudPlace>;
  /** Havruta/Sync/v2, for the sync between devices (sync/cloudStore.ts). Without it, one backup file is kept (cloud/index.ts). */
  store?(): Promise<import("../sync/engine").ShardStore>;
  /** Upload a file under shared/ and return a view link anyone with the link can open. Absent when the provider cannot make links. */
  shareFile?(file: File): Promise<Attachment>;
}

/** Largest file a post can carry through the author's cloud. */
export const MAX_SHARE_BYTES = 50 * 1024 * 1024;

export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, "_").trim().slice(0, 120) || "untitled";
}
