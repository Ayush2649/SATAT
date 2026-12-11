"use client";

import Link from "next/link";

/**
 * Shared full-page message for crashes and missing pages, so users always get
 * a way back instead of Next.js's default white page.
 */
export function ErrorScreen({
  title,
  message,
  onRetry,
  homeHref = "/dashboard",
  homeLabel = "Go to Today",
}: {
  title: string;
  message: string;
  onRetry?: () => void;
  homeHref?: string;
  homeLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="min-h-dvh flex items-center justify-center px-6 py-16 bg-[var(--satat-bg,#F6F3EC)]"
    >
      <div className="w-full max-w-sm text-center">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">SATAT</p>
        <h1 className="mt-3 font-serif text-3xl tracking-tight text-[var(--text-primary)]">{title}</h1>
        <p className="mt-3 text-base leading-relaxed text-[var(--text-secondary)]">{message}</p>
        <div className="mt-8 flex flex-col gap-3">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-12 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] px-6 text-base font-semibold text-white"
            >
              Try again
            </button>
          )}
          <Link
            href={homeHref}
            className="min-h-12 inline-flex items-center justify-center rounded-full border border-[var(--border-strong,rgba(28,25,23,0.14))] px-6 text-base font-semibold text-[var(--text-primary)]"
          >
            {homeLabel}
          </Link>
        </div>
      </div>
    </div>
  );
}
