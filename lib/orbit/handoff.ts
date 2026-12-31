/**
 * A message typed outside the chat, carried to the Orbit page and sent there once.
 * It is kept in memory and not in the address, so a link can never send a message for someone.
 */
const KEEP_MS = 60_000;
let waiting: { text: string; at: number } | null = null;

export function handToOrbit(text: string, now: number = Date.now()): void {
  const clean = text.trim();
  waiting = clean ? { text: clean, at: now } : null;
}

/** The waiting message, if it is recent. Reading it removes it. */
export function takeForOrbit(now: number = Date.now()): string | null {
  const message = waiting;
  waiting = null;
  return message && now - message.at < KEEP_MS ? message.text : null;
}

/** Opens the "What did you do?" sheet from anywhere in the app. */
export const TELL_ORBIT_EVENT = "satat:tell-orbit";
export const openTellOrbit = () => window.dispatchEvent(new Event(TELL_ORBIT_EVENT));
