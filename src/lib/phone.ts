/** A phone in the hand: touch, and a short side narrower than a tablet's. The extension can't be installed there. */
export const onPhone = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;

const HERE = "havruta.here";
/** They chose to connect from the phone without a computer: not offered again in this visit. */
export const stayOnPhone = () => { try { sessionStorage.setItem(HERE, "1"); } catch { /* private mode */ } };
export const staysOnPhone = () => { try { return !!sessionStorage.getItem(HERE); } catch { return false; } };

/** Opens "send the link to my computer" from anywhere (the demo strip listens, see DemoBanner). */
export const TO_COMPUTER = "havruta:to-computer";
export const askToComputer = () => window.dispatchEvent(new Event(TO_COMPUTER));
