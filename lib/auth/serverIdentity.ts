// lib/auth/serverIdentity.ts
// The dashboard layout verifies the session on the server before it renders. That
// verified user id is handed to the page so the app can start loading data at once,
// instead of first asking /api/auth/session the same question again.

let serverUid: string | null = null;
const subscribers = new Set<() => void>();

export function setServerUid(uid: string | null): void {
  const next = typeof uid === "string" && uid.length > 0 ? uid : null;
  if (next === serverUid) return;
  serverUid = next;
  subscribers.forEach((fn) => fn());
}

export function getServerUid(): string | null {
  return serverUid;
}

export function subscribeServerUid(fn: () => void): () => void {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}

export type IdentityPhase = "loading" | "authenticated" | "unauthenticated";

/**
 * Who the app should treat as signed in right now. The client session check always
 * wins once it has answered; the server-verified id only fills the wait before that.
 */
export function resolveIdentity(input: {
  sessionStatus: IdentityPhase;
  sessionUid: string | null;
  serverUid: string | null;
}): { expectedUid: string | null; phase: IdentityPhase } {
  if (input.sessionStatus === "loading") {
    return input.serverUid ? { expectedUid: input.serverUid, phase: "authenticated" } : { expectedUid: null, phase: "loading" };
  }
  if (input.sessionStatus === "authenticated") return { expectedUid: input.sessionUid, phase: "authenticated" };
  return { expectedUid: null, phase: "unauthenticated" };
}
