/**
 * The logo opening: the dot draws the SATAT loop, then the logo flies up into the header.
 * Long the very first time on a device, short on later fresh opens. It only plays when the
 * app is opened on Today, so a reminder that opens Fuel or Train goes straight there.
 */
export const OPENING_SEEN_KEY = "satat_opening_seen_v1";
/** Kept until the window is closed, so moving around or refreshing never replays it. */
export const OPENING_TAB_KEY = "satat_opening_tab_v1";
export const OPENING_DONE_EVENT = "satat:opening-done";
export const OPENING_ID = "satat-opening";

/** Runs `run` now, or once the opening has finished. Returns a function that cancels it. */
export function afterOpening(run: () => void): () => void {
  if (!document.documentElement.hasAttribute("data-opening")) {
    run();
    return () => {};
  }
  window.addEventListener(OPENING_DONE_EVENT, run, { once: true });
  return () => window.removeEventListener(OPENING_DONE_EVENT, run);
}
