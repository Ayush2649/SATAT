/**
 * Pure helpers for tracking the on-screen keyboard on phones.
 *
 * Android Chrome honours `interactive-widget=resizes-content`, so the layout
 * viewport (innerHeight) shrinks when the keyboard opens. iOS Safari ignores
 * it: innerHeight stays the same and only the visual viewport shrinks, so the
 * keyboard covers the bottom of the page. These helpers normalise both cases
 * into CSS variables that sheets and pages can size against.
 */

export interface ViewportSample {
  innerHeight: number;
  /** visualViewport.height, or innerHeight when the API is missing. */
  vvHeight: number;
  /** visualViewport.offsetTop (how far iOS has panned the visual viewport). */
  vvOffsetTop: number;
}

export interface ViewportMetrics {
  /** Height of the area the user can actually see, in px. */
  visibleHeight: number;
  /** Top of the visible area relative to the layout viewport, in px. */
  visibleTop: number;
  /** Height covered by an overlaying keyboard (iOS), in px. 0 on Android. */
  keyboardInset: number;
}

export function computeViewportMetrics(sample: ViewportSample): ViewportMetrics {
  const visibleHeight = Math.max(0, Math.round(sample.vvHeight));
  const visibleTop = Math.max(0, Math.round(sample.vvOffsetTop));
  const keyboardInset = Math.max(0, Math.round(sample.innerHeight - sample.vvHeight - sample.vvOffsetTop));
  return { visibleHeight, visibleTop, keyboardInset };
}

const TEXT_INPUT_TYPES = new Set([
  "text", "search", "email", "url", "tel", "password", "number", "date", "datetime-local", "month", "time", "week",
]);

/** True for elements that raise the on-screen keyboard when focused. */
export function isTextEntry(el: Element | null | undefined): el is HTMLElement {
  if (!el || typeof (el as HTMLElement).tagName !== "string") return false;
  const node = el as HTMLElement;
  if (node.isContentEditable) return true;
  const tag = node.tagName;
  if (tag === "TEXTAREA") return !(node as HTMLTextAreaElement).readOnly;
  if (tag !== "INPUT") return false;
  const input = node as HTMLInputElement;
  if (input.readOnly || input.disabled) return false;
  return TEXT_INPUT_TYPES.has((input.type || "text").toLowerCase());
}

export interface KeyboardSignal {
  isMobile: boolean;
  textFocused: boolean;
  /** Overlay inset from computeViewportMetrics (iOS). */
  keyboardInset: number;
  /** Current visible height. */
  visibleHeight: number;
  /** Tallest visible height seen at this width (keyboard closed). */
  baselineHeight: number;
}

/** Keyboard is open when a text field has focus and the visible area shrank. */
export function isKeyboardOpen(signal: KeyboardSignal): boolean {
  if (!signal.isMobile || !signal.textFocused) return false;
  if (signal.keyboardInset > 80) return true;
  return signal.baselineHeight - signal.visibleHeight > 120;
}
