/** Sharing to WhatsApp with a wa.me link. Course messages carry no personal details. */
export const SITE_URL = "https://havruta-app.github.io/";

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
