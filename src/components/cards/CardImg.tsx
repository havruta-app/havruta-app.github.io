/** The picture on one side of a flashcard (cut from a PDF). Only a picture held in the card itself is shown. */
import { useTranslation } from "react-i18next";
import type { Card } from "../../study/srs";

export function CardImg({ c, on, small }: { c: Pick<Card, "img" | "imgOn">; on: "front" | "back"; small?: boolean }) {
  const { t } = useTranslation();
  return c.img?.startsWith("data:image/jpeg") && (c.imgOn ?? "front") === on ? <img src={c.img} alt={t("studio.pictureAlt")} className={`my-1 rounded-lg bg-white object-contain w-auto max-w-full ${small ? "" : "mx-auto"}`} style={{ maxHeight: small ? "4rem" : "40dvh" }} /> : null;
}
