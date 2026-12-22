/** The text of Moodle's HTML. Parsed in a detached document: nothing runs and nothing loads. */
export function stripHtml(html: string) {
  return new DOMParser().parseFromString(html || "", "text/html").body.textContent?.replace(/\s+\n/g, "\n").trim() ?? "";
}
