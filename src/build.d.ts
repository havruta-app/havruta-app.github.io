/** Build id: commit and date, injected by vite.config.ts. */
declare const __APP_VERSION__: string;
declare module "*.json?core" { const d: Record<string, unknown>; export default d; }
declare module "*.json?rest" { const d: Record<string, unknown>; export default d; }
