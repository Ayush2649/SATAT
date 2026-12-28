"use client";

import React from "react";
import Link from "next/link";
import { useLandingAuth } from "@/hooks/useLandingAuth";
import Logo from "@/components/Logo";

export default function Footer() {
  const { handleStartOrSignIn } = useLandingAuth();
  return (
    <footer className="border-t border-[rgba(28,25,23,0.07)] dark:border-white/10 bg-[#F6F3EC] dark:bg-[#0A0D0B] transition-colors">
      <div className="w-full max-w-[1360px] xl:max-w-[1480px] mx-auto px-6 md:px-12 lg:px-16 py-8 text-xs text-[#57534E] dark:text-[#9CA39E]">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
          {/* Left: Brand identity + inline philosophical lineage note on the exact same row */}
          <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 text-xs">
            <Logo size={26} />
            <span className="font-serif text-base tracking-tight text-[#1C1917] dark:text-[#F4F1EA] font-semibold">
              satat.
            </span>
            <span className="text-[#6B645A] dark:text-[#6E7872]">·</span>
            <span className="font-sans text-xs text-[#6B645A] dark:text-[#6E7872] font-semibold">सतत्</span>
            <span className="text-[#6B645A] dark:text-[#6E7872] hidden sm:inline">—</span>
            <span className="text-xs text-[#6B645A] dark:text-[#9CA39E] leading-relaxed">
              Rooted in सतत् (Satat) — the Sanskrit word for continuous.
            </span>
          </div>

          {/* Right: Navigation links */}
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0 font-medium text-xs">
            <a href="#rhythm" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Timeline
            </a>
            <a href="#snap" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              AI Snap
            </a>
            <a href="#orbit" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Orbit
            </a>
            <a href="#proof" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Proof
            </a>
            <Link href="/calories" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Food calories
            </Link>
            <Link href="/exercises" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Exercises
            </Link>
            <Link href="/pricing" className="web-only inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Pricing
            </Link>
            <Link href="/privacy" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Terms
            </Link>
            <Link href="/refunds" className="web-only inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors">
              Refunds
            </Link>
            <button
              type="button"
              onClick={() => handleStartOrSignIn("/dashboard")}
              className="inline-flex items-center min-h-[44px] min-w-[44px] justify-center whitespace-nowrap hover:text-[#1C1917] dark:hover:text-[#F4F1EA] transition-colors cursor-pointer bg-transparent border-0 p-0 text-xs font-medium"
            >
              Sign in
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
