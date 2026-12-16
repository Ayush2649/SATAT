// lib/preload.ts
/**
 * Download on-demand screens a moment after the page has settled, so the page
 * itself opens fast and the first tap on Scan or Voice still feels instant.
 * Returns a cleanup function for useEffect.
 */
export function preloadWhenIdle(...loaders: Array<() => Promise<unknown>>): () => void {
  if (typeof window === "undefined") return () => {};
  const timer = setTimeout(() => {
    for (const load of loaders) load().catch(() => { /* fetched again on demand */ });
  }, 2500);
  return () => clearTimeout(timer);
}
