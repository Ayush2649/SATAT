"use client";

import { signOut } from "next-auth/react";
import { Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { getClientAuth } from "@/lib/firebase";
import { clearBrowserStorage } from "@/lib/playApp";
import { buttonClass } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

/** Asks for a typed DELETE, then removes the account. Used in Settings and on /delete-account. */
export default function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const [deleteText, setDeleteText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const handleDelete = async () => {
    if (deleting || deleteText.trim() !== "DELETE") return;
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch("/api/account/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "We couldn't delete your account. Please try again.");
      try { await getClientAuth().signOut(); } catch { /* the sign-in record is already gone */ }
      clearBrowserStorage();
      await signOut({ callbackUrl: "/" });
    } catch (err) {
      setDeleteError((err as Error).message);
      setDeleting(false);
    }
  };

  const close = () => { if (!deleting) onClose(); };

  return (
    <Sheet
      variant="dialog"
      title="Delete your SATAT account?"
      onClose={close}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} disabled={deleting} className="btn-secondary text-xs min-h-11 px-4">Cancel</button>
          <button type="button" onClick={handleDelete} disabled={deleting || deleteText.trim() !== "DELETE"} aria-busy={deleting} className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}>
            {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            {deleting ? "Deleting…" : "Delete forever"}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-[#57534E] dark:text-[#9CA39E]">
        <p>This permanently deletes your profile, goals, meals, workouts, body weight, water and daily notes, tasks, projects, health sync data and reminders. <strong className="text-[#1C1917] dark:text-[#F4F1EA]">It can&apos;t be undone.</strong></p>
        <p>We may keep one small record, without your name or email, so free trials and AI limits can&apos;t be reset. See the <a href="/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-2">Privacy Policy</a>.</p>
        <p>Want a copy first? Use <strong className="text-[#1C1917] dark:text-[#F4F1EA]">Download my data</strong> before deleting.</p>
        <label className="block text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EA]">
          Type DELETE to confirm
          <input value={deleteText} onChange={e => setDeleteText(e.target.value)} disabled={deleting} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            className="mt-1.5 w-full rounded-xl border border-[#1C1917]/15 dark:border-white/15 bg-white dark:bg-[#0F1311] px-3 py-2.5 text-base text-[#1C1917] dark:text-[#F4F1EA]" />
        </label>
        {deleteError && <p role="alert" className="text-xs font-semibold text-[#B8432F]">{deleteError}</p>}
      </div>
    </Sheet>
  );
}
