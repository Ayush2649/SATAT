import { useSyncExternalStore } from "react";

const DESKTOP = "(min-width: 1024px)";
const subscribe = (onChange: () => void) => {
  const media = window.matchMedia(DESKTOP);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};

/** True below the desktop layout. False on the server, so the first paint always matches. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => !window.matchMedia(DESKTOP).matches, () => false);
}
