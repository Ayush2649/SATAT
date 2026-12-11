"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sliders, RotateCcw, Loader2 } from "lucide-react";
import Sheet, { useSheetControls } from "@/components/ui/Sheet";

interface OnboardingSetupSettingsProps {
  isDevAuthorized?: boolean;
}

/** Lives inside the Sheet so it can hand the sheet's history entry to the navigation. */
function ResetFooter({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const { releaseHistory } = useSheetControls();
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const handleReset = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsResetting(true);
    setResetError(null);

    try {
      const res = await fetch("/api/onboarding/reset", { method: "POST" });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Couldn't reset setup. Try again.");
      }

      // Purge tour dismiss flags so fresh onboarding tour is reset
      try {
        localStorage.removeItem("satat_tour_v1");
        localStorage.removeItem("dailyos_tour_v1");
      } catch {
        /* storage restricted */
      }

      releaseHistory();
      router.replace("/onboarding");
      router.refresh();
    } catch (err: any) {
      setResetError(err?.message || "Couldn't reset setup. Try again.");
      busyRef.current = false;
      setIsResetting(false);
    }
  };

  return (
    <div className="space-y-3">
      {resetError && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {resetError}
        </div>
      )}
      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isResetting}
          className="btn-ghost text-xs min-h-11 px-4 py-2 rounded-xl font-bold"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={isResetting}
          aria-busy={isResetting}
          className="btn-danger text-xs min-h-11 px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isResetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
          <span>{isResetting ? "Resetting…" : "Reset"}</span>
        </button>
      </div>
    </div>
  );
}

export default function OnboardingSetupSettings({
  isDevAuthorized = false,
}: OnboardingSetupSettingsProps) {
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  return (
    <div className="space-y-4">
      {/* 1. Production Entry: Your SATAT Setup (§2) */}
      <div className="rounded-[24px] p-5 sm:p-6 transition-all bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.07] shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold tracking-tight text-[#1C1917] dark:text-[#F4F1EA]">
              Targets &amp; routine
            </h3>
            <p className="text-xs sm:text-sm leading-relaxed max-w-xl text-[#57534E] dark:text-[#9CA39E]">
              Review your daily calorie and macro targets and your sleep times.
            </p>
          </div>

          <Link
            href="/onboarding?mode=update"
            className="min-h-11 inline-flex items-center justify-center gap-2 text-xs sm:text-sm px-5 py-2.5 rounded-xl font-bold shrink-0 shadow-sm bg-[#C94A38] hover:bg-[#B23D2D] text-white transition-all cursor-pointer"
          >
            <Sliders className="w-4 h-4" />
            <span>Update setup</span>
          </Link>
        </div>
      </div>

      {/* 2. Developer Tools: Reset Onboarding State (§11, §12) (Rendered ONLY when authorized) */}
      {isDevAuthorized && (
        <div
          className="rounded-2xl p-5 border border-dashed transition-all"
          style={{
            background: "var(--surface-1)",
            borderColor: "var(--status-warning, #f59e0b)",
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <h3
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: "var(--text-1)" }}
              >
                Developer tools
              </h3>
              <p className="text-xs leading-relaxed" style={{ color: "var(--text-3)" }}>
                Reset onboarding completion state for repeated testing. Historical meals, workouts, weights, and custom templates are preserved.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              className="btn-secondary text-xs min-h-11 px-4 py-2 rounded-xl font-bold shrink-0 hover:border-red-500/50 hover:text-red-500 transition-colors flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset onboarding</span>
            </button>
          </div>
        </div>
      )}

      {/* Developer Reset Confirmation (§12) */}
      {showConfirmModal && (
        <Sheet
          variant="dialog"
          title="Reset onboarding for this account?"
          description="Your history will not be deleted."
          onClose={() => setShowConfirmModal(false)}
          footer={<ResetFooter onCancel={() => setShowConfirmModal(false)} />}
        >
          <div
            className="p-3.5 rounded-xl text-xs space-y-1.5 leading-relaxed"
            style={{ background: "var(--surface-3)", color: "var(--text-2)" }}
          >
            <p className="font-semibold" style={{ color: "var(--text-1)" }}>
              What this does:
            </p>
            <p>• Unsets onboarding completion flag and computed calorie/macro targets.</p>
            <p>• Removes starter workout templates generated by onboarding.</p>
            <p>• Preserves all meals, workouts, weights, tasks, projects, and custom templates.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}
