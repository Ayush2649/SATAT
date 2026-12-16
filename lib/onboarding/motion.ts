// lib/onboarding/motion.ts
/** 1 when moving to a later step (slides in from the right), -1 when going back. */
export function stepSlideDirection(from: number, to: number): 1 | -1 {
  return to < from ? -1 : 1;
}
