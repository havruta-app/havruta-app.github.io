/** The study partners' mood picture, loaded on its own. If it can't load (offline, a new version) the place stays empty. */
import { lazy, Suspense } from "react";
import type { DuoMood } from "./DuoMoodAvatar";

const Avatar = lazy(() => import("./DuoMoodAvatar").catch(() => ({ default: (() => null) as unknown as typeof import("./DuoMoodAvatar").default })));
export const Duo = ({ mood, size }: { mood: DuoMood; size: number }) => <Suspense fallback={<span aria-hidden className="inline-block shrink-0" style={{ width: size, height: size }} />}><Avatar mood={mood} size={size} /></Suspense>;
