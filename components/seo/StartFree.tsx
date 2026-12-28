"use client";
import React from "react";
import { useLandingAuth } from "@/hooks/useLandingAuth";

/** The one call to action on the public guide pages. Opens the app, or Google sign-in first. */
export default function StartFree({ to = "/dashboard", label = "Start free" }: { to?: string; label?: string }) {
  const { handleStartOrSignIn } = useLandingAuth();
  return (
    <button
      type="button"
      onClick={() => handleStartOrSignIn(to)}
      className="inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full bg-[#C94A38] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#B23D2D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C94A38]/40 focus-visible:ring-offset-2"
    >
      {label}
    </button>
  );
}
