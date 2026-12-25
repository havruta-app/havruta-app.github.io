// Where v2 reads the app from and where it writes. Import this first.
import path from "node:path";
import { fileURLToPath } from "node:url";
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const OUT = process.env.SOCIAL_OUT || path.join(ROOT, "social-v2-output");
// The new version (the dev branch, this checkout). It is not live yet, so every screen carries the small SOON label.
// After it is published: SOCIAL_SOON="" removes the label. To film what is live instead, point CAROUSELS_URL at a checkout of main.
process.env.CAROUSELS_URL ||= "http://localhost:5191";
export const SOON = process.env.SOCIAL_SOON ?? "העיצוב החדש · יגיע בקרוב";
process.env.CAROUSELS_OUT = path.join(OUT, "carousels");
process.env.REELS_OUT = path.join(OUT, "reels");
