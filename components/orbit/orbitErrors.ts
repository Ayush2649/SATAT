/** Turns a failed Orbit request into a message the user can act on. */
export class OrbitHttpError extends Error {
  constructor(public status: number, public serverMessage?: string) {
    super(`Orbit response error (${status})`);
    this.name = "OrbitHttpError";
  }
}

export function orbitErrorMessage(err: unknown, online: boolean = typeof navigator === "undefined" ? true : navigator.onLine): string {
  if (!online) return "You're offline. Check your connection and try again.";
  const status = err instanceof OrbitHttpError ? err.status : null;
  if (status === 401 || status === 403) return "Please sign in again.";
  if (status === 429) return (err as OrbitHttpError).serverMessage || "Too many requests — try again in a minute.";
  if (status === 400 || status === 413) return "That message couldn't be sent. Try a shorter message.";
  if (status !== null && status >= 500) return "Orbit is having trouble right now. Please try again.";
  return "Orbit couldn't connect right now. Please try again.";
}
