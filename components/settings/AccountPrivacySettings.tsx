"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { ShieldCheck, LogOut, Lock, Loader2, Download, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { getClientAuth } from "@/lib/firebase";
import { cardClass } from "@/components/ui/Card";
import { buttonClass } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

const outlineButton = "min-h-11 inline-flex items-center justify-center gap-2 press px-4 rounded-full text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

export default function AccountPrivacySettings() {
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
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

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await fetch("/api/account/export", { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "download failed");
      const blob = await res.blob();
      const name = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] || "satat-data.json";
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Your data is downloading.", "success");
    } catch (err) {
      const message = (err as Error)?.message;
      toast(message && message !== "download failed" ? message : "Couldn't download your data. Try again.", "error");
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async () => {
    if (deleting || deleteText.trim() !== "DELETE") return;
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch("/api/account/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "We couldn't delete your account. Please try again.");
      try { await getClientAuth().signOut(); } catch { /* the sign-in record is already gone */ }
      try { localStorage.clear(); sessionStorage.clear(); } catch { /* storage may be blocked */ }
      await signOut({ callbackUrl: "/" });
    } catch (err) {
      setDeleteError((err as Error).message);
      setDeleting(false);
    }
  };

  const closeDelete = () => { if (!deleting) { setDeleteOpen(false); setDeleteText(""); setDeleteError(""); } };

  return (
    <div className={cn(cardClass({ size: "md" }), "p-5 sm:p-6 space-y-4")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
          <h2 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA]">Data &amp; privacy</h2>
        </div>
        <span className="bg-[#EFECE4] dark:bg-[#1C221E] text-[#57534E] dark:text-[#9CA39E] text-xs font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 border border-[#1C1917]/[0.05] dark:border-white/[0.08]">
          <Lock className="w-3 h-3 text-[#2D6A4F] dark:text-[#34D399]" />
          No personalised ads
        </span>
      </div>

      <p className="text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
        Your records are stored in your SATAT account (Google Firebase, encrypted at rest) and are never sold. When you scan a meal, record your voice or message Orbit, that content is sent to AI services (DeepSeek, Google Gemini, Groq) to process it.{" "}
        <Link href="/privacy" className="font-semibold text-[#2D6A4F] dark:text-[#34D399] underline underline-offset-2">Privacy Policy</Link>
        {" · "}
        <Link href="/terms" className="font-semibold text-[#2D6A4F] dark:text-[#34D399] underline underline-offset-2">Terms</Link>
        {" · "}
        <Link href="/pricing" className="font-semibold text-[#2D6A4F] dark:text-[#34D399] underline underline-offset-2">Plans and AI limits</Link>
        {" · "}
        <Link href="/credits" className="font-semibold text-[#2D6A4F] dark:text-[#34D399] underline underline-offset-2">Photo credits</Link>
      </p>

      <div className="pt-3 flex flex-col gap-3 border-t border-[#1C1917]/[0.05] dark:border-white/[0.06]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="text-xs text-[#6B645A] dark:text-[#9CA39E]">A copy of everything in your account, as a JSON file.</div>
          <button type="button" onClick={handleDownload} disabled={downloading} aria-busy={downloading} className={`${outlineButton} text-[#2D6A4F] dark:text-[#34D399] border border-[#2D6A4F]/30 hover:bg-[#2D6A4F]/10`}>
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>{downloading ? "Preparing…" : "Download my data"}</span>
          </button>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="text-xs text-[#6B645A] dark:text-[#9CA39E]">On a shared device? Sign out when you&apos;re done.</div>
          <button type="button" onClick={() => setConfirmOpen(true)} disabled={signingOut} className={`${outlineButton} text-[#B8432F] hover:bg-red-500/10 border border-[#C94A38]/30`}>
            <LogOut className="w-3.5 h-3.5" />
            <span>{signingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="text-xs text-[#6B645A] dark:text-[#9CA39E]">Permanently delete your account and all its data.</div>
          <button type="button" onClick={() => setDeleteOpen(true)} className={`${outlineButton} text-white bg-[#B8432F] hover:bg-[#9F3826]`}>
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete account</span>
          </button>
        </div>
      </div>

      {confirmOpen && (
        <Sheet
          variant="dialog"
          title="Sign out of SATAT?"
          onClose={() => { if (!signingOut) setConfirmOpen(false); }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={signingOut} className="btn-secondary text-xs min-h-11 px-4">Cancel</button>
              <button type="button" onClick={handleSignOut} disabled={signingOut} aria-busy={signingOut} className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}>
                {signingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
          }
        >
          <p className="text-sm text-[#57534E] dark:text-[#9CA39E]">Your data stays saved. Sign in with the same Google account to pick up where you left off.</p>
        </Sheet>
      )}

      {deleteOpen && (
        <Sheet
          variant="dialog"
          title="Delete your SATAT account?"
          onClose={closeDelete}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closeDelete} disabled={deleting} className="btn-secondary text-xs min-h-11 px-4">Cancel</button>
              <button type="button" onClick={handleDelete} disabled={deleting || deleteText.trim() !== "DELETE"} aria-busy={deleting} className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}>
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {deleting ? "Deleting…" : "Delete forever"}
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm text-[#57534E] dark:text-[#9CA39E]">
            <p>This permanently deletes your profile, goals, meals, workouts, body weight, water and daily notes, tasks, projects, health sync data and reminders. <strong className="text-[#1C1917] dark:text-[#F4F1EA]">It can&apos;t be undone.</strong></p>
            <p>Want a copy first? Use <strong className="text-[#1C1917] dark:text-[#F4F1EA]">Download my data</strong> before deleting.</p>
            <label className="block text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EA]">
              Type DELETE to confirm
              <input value={deleteText} onChange={e => setDeleteText(e.target.value)} disabled={deleting} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                className="mt-1.5 w-full rounded-xl border border-[#1C1917]/15 dark:border-white/15 bg-white dark:bg-[#0F1311] px-3 py-2.5 text-base text-[#1C1917] dark:text-[#F4F1EA]" />
            </label>
            {deleteError && <p role="alert" className="text-xs font-semibold text-[#B8432F]">{deleteError}</p>}
          </div>
        </Sheet>
      )}
    </div>
  );
}
