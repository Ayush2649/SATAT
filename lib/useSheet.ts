"use client";

import { useEffect, useRef } from "react";

/**
 * Shared behaviour for every popup (sheet or dialog):
 *  - moves focus into the dialog and traps Tab inside it, restoring the opener on close
 *  - Escape closes it
 *  - the phone's Back button / gesture closes it instead of leaving the page
 *  - the page behind it stops scrolling
 *
 * Initial focus: on a mouse/keyboard device the element marked
 * `data-autofocus` is focused. On touch devices the dialog itself is focused,
 * so the keyboard never pops up during the opening animation.
 */

interface SheetEntry {
  id: string;
  close: () => void;
  withHistory: boolean;
  released: boolean;
}

const stack: SheetEntry[] = [];
let pendingSelfPops = 0;
let popListenerInstalled = false;
let scrollLocks = 0;
let savedOverflow: { body: string; shell: string } | null = null;

function historyState(): Record<string, unknown> {
  const state = window.history.state;
  return state && typeof state === "object" ? state : {};
}

function onPopState() {
  if (pendingSelfPops > 0) {
    // This pop was our own history.back() after a sheet closed normally.
    pendingSelfPops -= 1;
    // If another sheet opened before that back() ran, its entry was popped:
    // put it back so Back still closes it.
    const top = stack.at(-1);
    if (top?.withHistory && historyState().satatSheet !== top.id) {
      window.history.pushState({ ...historyState(), satatSheet: top.id }, "");
    }
    return;
  }
  const top = stack.at(-1);
  if (!top || !top.withHistory) return;
  if (historyState().satatSheet !== top.id) {
    top.released = true; // its entry is already gone
    top.close();
  }
}

function lockScroll() {
  if (scrollLocks++ > 0) return;
  const shell = document.querySelector<HTMLElement>(".app-shell-content");
  savedOverflow = { body: document.body.style.overflow, shell: shell?.style.overflow ?? "" };
  document.body.style.overflow = "hidden";
  if (shell) shell.style.overflow = "hidden";
}

function unlockScroll() {
  if (--scrollLocks > 0) return;
  scrollLocks = 0;
  const shell = document.querySelector<HTMLElement>(".app-shell-content");
  document.body.style.overflow = savedOverflow?.body ?? "";
  if (shell) shell.style.overflow = savedOverflow?.shell ?? "";
  savedOverflow = null;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]';

export interface UseSheetOptions {
  active?: boolean;
  /** Push a history entry so Back closes the sheet. Default true. */
  history?: boolean;
  /** Lock page scroll behind the sheet. Default true. */
  lockScroll?: boolean;
}

export interface SheetControls {
  /**
   * Call before navigating away from inside the sheet (then use
   * router.replace) so closing does not also undo the navigation.
   */
  releaseHistory: () => void;
}

export function useSheet(onClose: () => void, options: UseSheetOptions = {}): SheetControls {
  const { active = true, history = true, lockScroll: lock = true } = options;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const entryRef = useRef<SheetEntry | null>(null);

  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    const entry: SheetEntry = {
      id: Math.random().toString(36).slice(2, 10),
      close: () => closeRef.current(),
      withHistory: history,
      released: false,
    };
    entryRef.current = entry;
    stack.push(entry);

    if (history) {
      if (!popListenerInstalled) {
        window.addEventListener("popstate", onPopState);
        popListenerInstalled = true;
      }
      // Keep Next.js' own state so its router treats Back as a same-page restore.
      window.history.pushState({ ...historyState(), satatSheet: entry.id }, "");
    }
    if (lock) lockScroll();

    let dialog: HTMLElement | null = null;
    // The newest dialog in the DOM belongs to the newest sheet (portals append).
    const findDialog = () =>
      (dialog ??= Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).at(-1) ?? null);
    const frame = requestAnimationFrame(() => {
      findDialog();
      if (!dialog || dialog.contains(document.activeElement)) return;
      const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
      const preferred = coarse ? null : dialog.querySelector<HTMLElement>("[data-autofocus]");
      if (preferred) {
        preferred.focus();
      } else {
        if (!dialog.hasAttribute("tabindex")) dialog.setAttribute("tabindex", "-1");
        dialog.focus({ preventScroll: true });
      }
    });

    const keydown = (event: KeyboardEvent) => {
      if (stack.at(-1) !== entry || !findDialog() || !dialog) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.getClientRects().length > 0,
      );
      const first = elements[0];
      const last = elements.at(-1);
      if (!first) {
        event.preventDefault();
        return;
      }
      const activeEl = document.activeElement;
      if (event.shiftKey && (activeEl === first || activeEl === dialog || !dialog.contains(activeEl))) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (activeEl === last || !dialog.contains(activeEl))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keydown);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keydown);
      const index = stack.indexOf(entry);
      if (index >= 0) stack.splice(index, 1);
      entryRef.current = null;
      if (lock) unlockScroll();
      if (history && !entry.released && historyState().satatSheet === entry.id) {
        pendingSelfPops += 1;
        window.history.back();
      }
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return {
    releaseHistory: () => {
      if (entryRef.current) entryRef.current.released = true;
    },
  };
}
