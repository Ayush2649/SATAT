"use client";

import { signOut } from "next-auth/react";
import { ShieldCheck, LogOut, Lock, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

export default function AccountPrivacySettings() {
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const busyRef = useRef(false);

  const handleSignOut = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSigningOut(true);
    try {
      await signOut({ callbackUrl: "/" });
    } catch {
      busyRef.current = false;
      setSigningOut(false);
      toast("Couldn't sign you out. Check your connection and try again.", "error");
    }
  };

  return (
    <div className="bg-[#FCFBF9] dark:bg-[#141916] rounded-[24px] p-5 sm:p-6 border border-[#1C1917]/[0.06] dark:border-white/[0.07] shadow-xs space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
          <h2 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA]">
            Data Ownership & Privacy
          </h2>
        </div>
        <span className="bg-[#EFECE4] dark:bg-[#1C221E] text-[#57534E] dark:text-[#9CA39E] text-xs font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 border border-[#1C1917]/[0.05] dark:border-white/[0.08]">
          <Lock className="w-3 h-3 text-[#2D6A4F] dark:text-[#34D399]" />
          Zero Third-Party Tracking
        </span>
      </div>

      <p className="text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
        Your body measurements, daily activity, and nutrition records are strictly private to your Google account and encrypted at rest in Firestore. SATAT never sells your personal records.
      </p>

      <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-[#1C1917]/[0.05] dark:border-white/[0.06]">
        <div className="text-xs text-[#6B645A] dark:text-[#9CA39E]">
          On a shared device? Sign out when you&apos;re done.
        </div>

        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          disabled={signingOut}
          className="min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-[#B8432F] hover:bg-red-500/10 border border-[#C94A38]/30 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{signingOut ? "Signing out…" : "Sign out"}</span>
        </button>
      </div>

      {confirmOpen && (
        <Sheet
          variant="dialog"
          title="Sign out of SATAT?"
          onClose={() => { if (!signingOut) setConfirmOpen(false); }}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={signingOut}
                className="btn-secondary text-xs min-h-11 px-4"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-busy={signingOut}
                className="min-h-11 px-4 rounded-xl text-xs font-bold text-white bg-[#C94A38] hover:bg-[#B23D2D] inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {signingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
          }
        >
          <p className="text-sm text-[#57534E] dark:text-[#9CA39E]">
            Your data stays saved. Sign in with the same Google account to pick up where you left off.
          </p>
        </Sheet>
      )}
    </div>
  );
}
