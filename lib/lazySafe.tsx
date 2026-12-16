"use client";

import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import Sheet from "@/components/ui/Sheet";

type Loader<P> = () => Promise<{ default: ComponentType<P> }>;

/** Wraps a screen's download so a failure gives the fallback instead of crashing the page. */
export function safeLoader<P>(loader: Loader<P>, Fallback: ComponentType<any>): Loader<P> {
  return () => loader().catch(() => ({ default: Fallback as ComponentType<P> }));
}

/**
 * A screen that is downloaded only when first shown. If the download fails
 * (offline, or the app was updated underneath an open tab) the fallback shows.
 */
export function lazySafe<P>(loader: Loader<P>, Fallback?: ComponentType<any>) {
  // A dialog (one with a fallback) shows "Opening…" while it downloads; a silent screen shows nothing.
  // next/dynamic needs its options written out as an object literal at each call.
  if (Fallback) return dynamic(safeLoader(loader, Fallback), { ssr: false, loading: OpeningOverlay });
  return dynamic(safeLoader(loader, () => null), { ssr: false });
}

/** Shown at once when a dialog is tapped before its code has arrived. */
export function OpeningOverlay() {
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-[100] flex items-center justify-center" style={{ background: "rgba(0,0,0,0.35)" }}>
      <span className="rounded-full px-5 py-3 text-sm font-medium shadow-lg" style={{ background: "var(--surface-1, #fff)", color: "var(--text-1, #111)" }}>
        Opening…
      </span>
    </div>
  );
}

/** Fallback for an on-demand dialog that could not be downloaded. */
export function LoadFailedSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet
      variant="dialog"
      size="sm"
      title="Couldn't open this"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary text-xs min-h-11 px-4">Close</button>
          <button type="button" onClick={() => window.location.reload()} data-autofocus className="btn-primary text-xs min-h-11 px-4">Reload</button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>
        Check your connection, then reload the app. Nothing you entered on this page is saved until you save it.
      </p>
    </Sheet>
  );
}
