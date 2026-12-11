"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSheet, type SheetControls } from "@/lib/useSheet";

/**
 * The one popup shell for the app.
 *
 * Phones: a bottom sheet that always fits the *visible* screen. When the
 * keyboard opens it sits directly on top of the keyboard (iOS and Android),
 * the body scrolls, and the footer (primary action) stays visible.
 * Larger screens: a centred dialog.
 *
 * Behaviour (Escape, Back button, focus trap, scroll lock) comes from useSheet.
 * Mark the field that should get focus on desktop with `data-autofocus`;
 * never use `autoFocus` inside a sheet.
 */

const SheetContext = createContext<SheetControls>({ releaseHistory: () => {} });

/** Access sheet controls (e.g. releaseHistory before navigating away). */
export function useSheetControls() {
  return useContext(SheetContext);
}

export interface SheetProps {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  /** Small uppercase label above the title. */
  eyebrow?: React.ReactNode;
  /** One line under the title. */
  description?: React.ReactNode;
  /** Pinned below the scrolling body: put the primary action here. */
  footer?: React.ReactNode;
  /** Extra controls in the header, left of the close button. */
  headerActions?: React.ReactNode;
  /** Accessible name when the title is not plain text. */
  ariaLabel?: string;
  size?: "sm" | "md" | "lg";
  /** "sheet" = bottom sheet on phones; "dialog" = centred on every screen. */
  variant?: "sheet" | "dialog";
  closeOnBackdrop?: boolean;
  /** Hide the built-in header (the body supplies its own). */
  hideHeader?: boolean;
  /** Push a history entry so Back closes the sheet. Default true. */
  history?: boolean;
  className?: string;
  bodyClassName?: string;
  /** Close button label; defaults to "Close <title>". */
  closeLabel?: string;
}

const SIZE: Record<NonNullable<SheetProps["size"]>, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
};

export default function Sheet(props: SheetProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || typeof document === "undefined") return null;
  return createPortal(<SheetInner {...props} />, document.body);
}

function SheetInner({
  title,
  onClose,
  children,
  eyebrow,
  description,
  footer,
  headerActions,
  ariaLabel,
  size = "md",
  variant = "sheet",
  closeOnBackdrop = true,
  hideHeader = false,
  history = true,
  className,
  bodyClassName,
  closeLabel,
}: SheetProps) {
  const titleId = useId();
  const controls = useSheet(onClose, { history });
  const label = ariaLabel ?? (typeof title === "string" ? title : undefined);
  const isSheet = variant === "sheet";

  return (
    <SheetContext.Provider value={controls}>
      {/* Backdrop covers the whole layout viewport. */}
      <div
        aria-hidden
        className="fixed inset-0 z-[9998] bg-[#191D1A]/65 backdrop-blur-xs animate-fade-in"
        onClick={closeOnBackdrop ? onClose : undefined}
      />
      {/* Positioner covers only the visible area, so the panel sits above the keyboard. */}
      <div
        className={cn(
          "fixed inset-x-0 z-[9999] flex flex-col items-center pointer-events-none",
          isSheet ? "justify-end sm:justify-center sm:p-4" : "justify-center p-4",
        )}
        style={{ top: "var(--app-vvtop, 0px)", height: "var(--app-vvh, 100dvh)" }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={hideHeader ? label : undefined}
          aria-labelledby={hideHeader ? undefined : titleId}
          className={cn(
            "pointer-events-auto relative w-full flex flex-col overflow-hidden outline-none",
            "bg-[#FCFBF9] dark:bg-[#141916] text-[#1C1917] dark:text-[#F4F1EA]",
            "border border-[#1C1917]/10 dark:border-white/10 shadow-2xl",
            isSheet
              ? "rounded-t-[28px] sm:rounded-[28px] max-h-[94%] sm:max-h-[min(92dvh,100%)] animate-slide-up"
              : "rounded-[28px] max-w-sm max-h-full animate-scale-in",
            isSheet && SIZE[size],
            className,
          )}
        >
          {!hideHeader && (
            <div className="shrink-0 flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-[#1C1917]/[0.06] dark:border-white/[0.06]">
              <div className="min-w-0">
                {eyebrow && (
                  <p className="text-[10px] font-bold tracking-[0.14em] uppercase text-[#E05A47] mb-0.5">{eyebrow}</p>
                )}
                <h2 id={titleId} className="font-serif text-xl sm:text-2xl leading-tight text-[#1C1917] dark:text-[#F4F1EA]">
                  {title}
                </h2>
                {description && <p className="text-xs text-[#78716C] dark:text-[#A8A29E] mt-0.5">{description}</p>}
              </div>
              <div className="flex items-center gap-1 shrink-0 -mr-1.5">
                {headerActions}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={closeLabel ?? `Close ${label ?? "dialog"}`}
                  className="w-10 h-10 rounded-full flex items-center justify-center bg-[#EFECE4] dark:bg-white/[0.08] hover:bg-[#E2DDD2] dark:hover:bg-white/[0.14] text-[#1C1917] dark:text-[#F4F1EA] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <div
            className={cn(
              "flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 no-scrollbar",
              !footer && isSheet && "sheet-safe-bottom pb-[max(1rem,env(safe-area-inset-bottom))]",
              bodyClassName,
            )}
          >
            {children}
          </div>

          {footer && (
            <div
              data-sheet-footer
              className={cn(
                "shrink-0 px-5 pt-3 border-t border-[#1C1917]/[0.06] dark:border-white/[0.06] bg-[#FCFBF9] dark:bg-[#141916]",
                isSheet ? "sheet-safe-bottom pb-[max(0.75rem,env(safe-area-inset-bottom))]" : "pb-4",
              )}
            >
              {footer}
            </div>
          )}
        </div>
      </div>
    </SheetContext.Provider>
  );
}
