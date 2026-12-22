import { go } from "./hooks";

/** Settings, with the group of this card opened and scrolled to. */
export const toSetting = (id: string) => {
  sessionStorage.setItem("havruta.scrollTo", `set-${id}`);
  go("settings");
  dispatchEvent(new Event("havruta:settings-jump")); // when Settings is already open
};
