/** Opens the assistant's side panel from anywhere. Tiny on purpose: the panel itself loads only when asked for. */
export type AskPlace = "general" | "exam" | "grades" | "pdf" | "staff" | "help";
export interface AskDetail { place: AskPlace; courseId?: string; /** Text to start from, put in the box for the student to finish. */ seed?: string; /** A passage or page the question is about. */ quote?: { label: string; text: string } }
export const ASK_EVENT = "havruta:ask";
export const askAi = (d: AskDetail) => dispatchEvent(new CustomEvent(ASK_EVENT, { detail: d }));
