// lib/countUp.ts
/** The number to show `progress` (0..1) of the way through a count-up to `target`. Eases out. */
export function countUpValue(target: number, progress: number): number {
  if (!Number.isFinite(target)) return 0;
  const t = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 1));
  const eased = 1 - Math.pow(1 - t, 3);
  return Math.round(target * eased);
}
