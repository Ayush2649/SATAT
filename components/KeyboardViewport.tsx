"use client";

import { useEffect } from "react";
import { computeViewportMetrics, isKeyboardOpen, isTextEntry } from "@/lib/keyboardViewport";

/**
 * Publishes the visible viewport as CSS variables on <html>:
 *   --app-vvh   visible height (shrinks with the keyboard on iOS and Android)
 *   --app-vvtop visible top offset (iOS pans the page under the keyboard)
 *   --app-kb    height an overlaying keyboard covers (iOS only)
 * and sets html[data-keyboard="open"] while the keyboard is up.
 *
 * It also scrolls a focused field into view once the keyboard has opened,
 * so inputs near the bottom of a page or sheet never sit under it.
 */
export default function KeyboardViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    let baselineWidth = window.innerWidth;
    let baselineHeight = vv?.height ?? window.innerHeight;
    let open = false;
    let frame = 0;
    let revealTimer: number | undefined;

    const apply = () => {
      frame = 0;
      const metrics = computeViewportMetrics({
        innerHeight: window.innerHeight,
        vvHeight: vv?.height ?? window.innerHeight,
        vvOffsetTop: vv?.offsetTop ?? 0,
      });
      if (window.innerWidth !== baselineWidth) {
        baselineWidth = window.innerWidth;
        baselineHeight = metrics.visibleHeight;
      }
      const textFocused = isTextEntry(document.activeElement);
      if (!textFocused) baselineHeight = Math.max(baselineHeight, metrics.visibleHeight);

      root.style.setProperty("--app-vvh", `${metrics.visibleHeight}px`);
      root.style.setProperty("--app-vvtop", `${metrics.visibleTop}px`);
      root.style.setProperty("--app-kb", `${metrics.keyboardInset}px`);

      if (textFocused && metrics.visibleHeight < lastVisibleHeight - 40) queueReveal(150);
      lastVisibleHeight = metrics.visibleHeight;

      const next = isKeyboardOpen({
        isMobile: window.innerWidth < 768,
        textFocused,
        keyboardInset: metrics.keyboardInset,
        visibleHeight: metrics.visibleHeight,
        baselineHeight,
      });
      if (next !== open) {
        open = next;
        if (open) root.setAttribute("data-keyboard", "open");
        else root.removeAttribute("data-keyboard");
        window.dispatchEvent(new CustomEvent("satat:keyboard-state", { detail: { open } }));
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };

    const revealFocused = () => {
      const el = document.activeElement;
      if (!isTextEntry(el) || window.innerWidth >= 768) return;
      const rect = el.getBoundingClientRect();
      const top = vv?.offsetTop ?? 0;
      let bottom = top + (vv?.height ?? window.innerHeight);
      // Inside a sheet, the pinned footer covers the bottom of the visible area.
      const footer = el.closest('[role="dialog"]')?.querySelector("[data-sheet-footer]");
      if (footer) bottom = Math.min(bottom, footer.getBoundingClientRect().top);
      if (rect.top < top + 64 || rect.bottom > bottom - 16) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };

    // The keyboard often finishes opening after focus lands, so reveal again
    // whenever the visible area shrinks while a field is focused.
    let lastVisibleHeight = vv?.height ?? window.innerHeight;
    const queueReveal = (delay: number) => {
      window.clearTimeout(revealTimer);
      revealTimer = window.setTimeout(revealFocused, delay);
    };

    const onFocusIn = (event: FocusEvent) => {
      schedule();
      if (!isTextEntry(event.target as Element)) return;
      // Wait for the keyboard animation and viewport resize to finish.
      queueReveal(350);
    };
    const onFocusOut = () => {
      window.clearTimeout(revealTimer);
      // Focus may be moving to another field; re-check on the next frame.
      schedule();
    };

    apply();
    vv?.addEventListener("resize", schedule);
    vv?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(revealTimer);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      root.removeAttribute("data-keyboard");
    };
  }, []);

  return null;
}
