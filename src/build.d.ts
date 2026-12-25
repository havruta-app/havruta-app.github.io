/** Build id: commit and date, injected by vite.config.ts. */
declare const __APP_VERSION__: string;
/** The release number in package.json: raised only when there is something worth telling (src/version/releases.ts). */
declare const __RELEASE__: string;
declare module "*.json?core" { const d: Record<string, unknown>; export default d; }
declare module "*.json?rest" { const d: Record<string, unknown>; export default d; }
/** Moods of the study partners with a picture of their own in public/assets (vite.config.ts). */
declare const __DUO_ART__: string[];
