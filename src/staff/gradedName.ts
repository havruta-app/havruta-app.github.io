/** "hw_104.pdf" → "hw_104_graded.pdf", safe on every system. */
export const gradedName = (name: string) => `${(name.split("/").pop() || "submission").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[\\:*?"<>|]+/g, "_").trim() || "submission"}_graded.pdf`;
