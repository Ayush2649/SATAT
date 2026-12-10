"use client";
import { useSheet } from "@/lib/useSheet";

/**
 * Focus the active dialog, contain Tab navigation, close on Escape or the
 * phone's Back button, lock page scroll and restore the opener.
 * Kept for existing callers; new popups should use <Sheet>.
 */
export function useDialogFocus(onClose: () => void, active = true) {
  return useSheet(onClose, { active });
}
