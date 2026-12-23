// lib/auth/whenSignedIn.ts
// Screens can appear from their saved copy a moment before the database sign-in has
// finished. A change made in that moment waits here instead of being refused.

const MAX_WAIT_MS = 15_000;
let waiting: { promise: Promise<void>; release: () => void } | null = null;

export function setSigningIn(signingIn: boolean): void {
  if (signingIn && !waiting) {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => { release = resolve; });
    waiting = { promise, release };
  } else if (!signingIn && waiting) {
    waiting.release();
    waiting = null;
  }
}

/** Resolves once sign-in has settled, or after a cap so nothing waits forever. */
export async function whenSignedIn(): Promise<void> {
  if (!waiting) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([waiting.promise, new Promise<void>((r) => { timer = setTimeout(r, MAX_WAIT_MS); })]);
  clearTimeout(timer);
}
