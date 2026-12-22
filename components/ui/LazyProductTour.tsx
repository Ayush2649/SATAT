"use client";

import { useEffect, useState } from "react";
import { lazySafe } from "@/lib/lazySafe";
import { REEL_SEEN_KEY } from "@/lib/onboarding/demoReel";

const ProductTour = lazySafe(() => import("@/components/ui/ProductTour"));

const TOUR_KEYS = [REEL_SEEN_KEY];

/** The welcome tour is only downloaded for someone who has not seen it yet. */
export default function LazyProductTour() {
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    const seen = TOUR_KEYS.some((k) => {
      try { return Boolean(localStorage.getItem(k)); } catch { return false; }
    });
    if (!seen) setNeeded(true);
  }, []);
  if (!needed) return null;
  return <ProductTour />;
}
