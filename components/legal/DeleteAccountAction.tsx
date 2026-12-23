"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useLandingAuth } from "@/hooks/useLandingAuth";
import DeleteAccountDialog from "@/components/settings/DeleteAccountDialog";

const BUTTON = "press whitespace-nowrap inline-flex min-h-12 items-center justify-center rounded-full px-6 text-sm font-bold text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]";

/** Sign in, then delete. Works in any browser, so nobody has to install the app again. */
export default function DeleteAccountAction() {
  const { data: session, status } = useSession();
  const { busy, handleStartOrSignIn } = useLandingAuth();
  const [open, setOpen] = useState(false);

  if (status === "loading") return <p role="status" className="mt-6 text-sm text-[#57534E] dark:text-[#9CA39E]">Checking whether you&apos;re signed in…</p>;

  if (!session?.user) {
    return (
      <button type="button" disabled={busy} onClick={() => handleStartOrSignIn("/delete-account")} className={`${BUTTON} mt-6 bg-[#2D6A4F] hover:bg-[#23533D]`}>
        {busy ? "Opening Google…" : "Sign in with Google"}
      </button>
    );
  }

  return (
    <div className="mt-6">
      <p className="text-sm text-[#44403C] dark:text-[#D6D3CC]">Signed in as <strong className="break-all">{session.user.email}</strong></p>
      <button type="button" onClick={() => setOpen(true)} className={`${BUTTON} mt-3 bg-[#B8432F] hover:bg-[#9F3826]`}>Delete my account</button>
      {open && <DeleteAccountDialog onClose={() => setOpen(false)} />}
    </div>
  );
}
