"use client";
import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useSession } from "next-auth/react";
import Logo from "@/components/Logo";

/** Where "home" is for the pages anyone can open: the app when signed in, the landing page otherwise. */
export const homeHref = (signedIn: boolean) => (signedIn ? "/dashboard" : "/");

type Win = { history: { length: number; back: () => void }; location: { assign: (url: string) => void } };

/** Previous screen if there is one; home when the page was opened directly (a shared link, a new tab). */
export function goBack(home: string, win: Win = window) {
  if (win.history.length > 1) win.history.back();
  else win.location.assign(home);
}

const useHome = () => homeHref(!!useSession().data);

export function PublicPageHeader() {
  const home = useHome();
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        data-leaves-page
        onClick={() => goBack(home)}
        className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-[#44403C] dark:text-[#D6D3CC] transition-colors hover:bg-[#1C1917]/5 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F]/40"
      >
        <ArrowLeft size={18} aria-hidden="true" />Back
      </button>
      <Link href={home} className="inline-flex min-h-11 items-center gap-2 font-serif text-lg font-semibold">
        <Logo size={30} /> satat.
      </Link>
    </div>
  );
}

export function BackToAppLink() {
  return (
    <Link href={useHome()} className="min-h-11 inline-flex items-center underline underline-offset-4">Back to SATAT</Link>
  );
}
