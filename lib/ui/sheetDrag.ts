/** Rules for dragging a bottom sheet with a finger. Pure, so they can be tested. */

/** How far the sheet moves for a finger movement. Down follows 1:1; up resists. */
export function dragOffset(delta: number): number {
  if (!Number.isFinite(delta)) return 0;
  if (delta >= 0) return delta;
  return -Math.min(24, Math.sqrt(-delta) * 2.4);
}

export interface DragRelease {
  /** Pixels dragged downward when the finger lifted. */
  distance: number;
  /** Downward speed at release, in px per ms. */
  velocity: number;
  /** Height of the sheet in px. */
  height: number;
}

/** Close on a long drag (over a third of the sheet) or a quick downward flick. */
export function shouldDismiss({ distance, velocity, height }: DragRelease): boolean {
  if (!(height > 0) || !(distance > 0)) return false;
  if (distance >= height * 0.35) return true;
  return distance >= 24 && velocity >= 0.6;
}

/** A finger that stopped moving before lifting is not a flick, however fast it moved earlier. */
export function releaseVelocity(lastVelocity: number, msSinceLastMove: number): number {
  if (!Number.isFinite(lastVelocity) || !(msSinceLastMove < 100)) return 0;
  return lastVelocity;
}
