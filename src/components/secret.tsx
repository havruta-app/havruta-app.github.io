/**
 * Password managers take any password field for a sign-in, and the text field before it for the user name.
 * On the settings screen that field was the search: it was filled by itself with whatever name was saved, and the open category went away.
 */
import type { ChangeEvent, ComponentProps, CSSProperties } from "react";
import { Input } from "./ui";

const DOTS = "-webkit-text-security";
/** A key that is not a sign-in (AI, relay): dots on the screen, and nothing for a password manager to fill or to keep. */
export function SecretInput(p: ComponentProps<typeof Input>) {
  const dots = typeof CSS !== "undefined" && CSS.supports(DOTS, "disc");
  return <Input spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete={dots ? "off" : "new-password"} {...p} data-secret type={dots ? "text" : "password"} style={{ ...p.style, ...(dots ? { WebkitTextSecurity: "disc" } as CSSProperties : {}) }} />;
}

/** Next to a new code: the name it is kept under, so that it isn't kept under the name of the computer. */
export const SaveAs = ({ name = "Havruta" }: { name?: string }) => <input type="text" autoComplete="username" value={name} readOnly hidden aria-hidden tabIndex={-1} />;

/** Written by a person: a browser that fills a field by itself doesn't put the cursor in it first. */
export const typed = (e: ChangeEvent<HTMLInputElement>) => document.activeElement === e.target;
