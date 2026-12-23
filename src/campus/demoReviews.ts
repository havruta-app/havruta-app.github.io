/** Invented reviews for the demo, so that it never calls another site. */
import type { CfReview } from "./cfReviews";
const day = (d: string) => Date.parse(d);
export const demoReviews = (): CfReview[] => [
  { semester: "2025a", general: 5, load: 3, at: day("2026-03-02"), text: "חוות דעת לדוגמה.\nההרצאות ברורות מאוד, ושווה להגיע. המבחן היה דומה למבחני עבר." },
  { semester: "2024b", general: 4, load: 4, at: day("2025-08-11"), text: "חוות דעת לדוגמה.\nהרבה שיעורי בית, אבל הם מכינים טוב למבחן. כדאי להתחיל אותם מוקדם." },
  { semester: "2024a", general: 3, load: 5, at: day("2025-03-20"), text: "חוות דעת לדוגמה.\nקורס עמוס. התרגולים עזרו לי יותר מההרצאות." },
  { semester: "2023b", general: 5, load: 3, at: day("2024-09-01"), text: "חוות דעת לדוגמה.\nאחד הקורסים היותר מעניינים בתואר." },
];
