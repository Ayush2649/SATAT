/** Light vibration feedback. Android only: iOS Safari has no web vibration. */
export type HapticKind = "tap" | "success" | "warning";

const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 8,
  success: [10, 40, 14],
  warning: [18, 60, 18],
};

type Vibrator = { vibrate?: (pattern: number | number[]) => boolean };

/** Returns true when the device accepted the vibration. Never throws. */
export function haptic(
  kind: HapticKind = "tap",
  nav: Vibrator | undefined = typeof navigator === "undefined" ? undefined : (navigator as Vibrator),
): boolean {
  try {
    if (!nav || typeof nav.vibrate !== "function") return false;
    return nav.vibrate(PATTERNS[kind]) !== false;
  } catch {
    return false;
  }
}
