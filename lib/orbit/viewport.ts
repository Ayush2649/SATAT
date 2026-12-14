export interface OrbitViewportMeasurement {
  baselineHeight: number;
  visualHeight: number;
  headerHeight?: number;
  scale?: number;
}

export const ORBIT_KEYBOARD_THRESHOLD = 120;

/** Focus is not a virtual keyboard: use the actual unobstructed viewport. */
export function measureOrbitViewport({ baselineHeight, visualHeight, headerHeight = 0, scale = 1 }: OrbitViewportMeasurement) {
  const baseline = Number.isFinite(baselineHeight) ? Math.max(0, baselineHeight) : 0;
  const visible = Number.isFinite(visualHeight) && visualHeight > 0 ? visualHeight : baseline;
  const header = Number.isFinite(headerHeight) ? Math.max(0, headerHeight) : 0;
  const occlusion = Math.max(0, baseline - visible);
  const keyboardOpen = scale <= 1.05 && occlusion > ORBIT_KEYBOARD_THRESHOLD;
  return {
    availableHeight: Math.max(0, visible - header),
    keyboardOpen,
    keyboardOffset: keyboardOpen ? occlusion : 0,
  };
}

/**
 * Top of the fixed Orbit root on iOS. While the keyboard is still animating in, WebKit
 * reports a transient visual-viewport offset; using it then pushed the whole chat down
 * and left an empty band above the header (video 2026-12-14). Only follow the offset
 * once the keyboard is really open.
 */
export function orbitFixedTop({ keyboardOpen, offsetTop, headerHeight = 0 }: { keyboardOpen: boolean; offsetTop: number; headerHeight?: number }) {
  const header = Number.isFinite(headerHeight) ? Math.max(0, headerHeight) : 0;
  const offset = keyboardOpen && Number.isFinite(offsetTop) ? Math.max(0, offsetTop) : 0;
  return offset + header;
}
