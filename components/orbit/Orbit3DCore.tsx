"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { OrbitHalo, type OrbitMood } from "./OrbitHalo";
import type { OrbitState } from "./OrbitMark";

export interface Orbit3DCoreProps {
  size?: "sm" | "md" | "lg" | "xl" | number;
  state?: OrbitState;
  /** Overrides the mood derived from `state`. */
  mood?: OrbitMood;
  /** Eyes follow the pointer while Orbit is idle. */
  watchPointer?: boolean;
  className?: string;
  /** Accepted for caller compatibility; Halo has no radar decoration. */
  showRadar?: boolean;
}

/** Responsive stage retaining the existing size and accessibility contracts. */
export function Orbit3DCore({ size = "lg", state = "idle", mood, watchPointer, className }: Orbit3DCoreProps) {
  const pixels = typeof size === "number" ? size : { sm: 38, md: 92, lg: 184, xl: 224 }[size];
  return (
    <div data-testid="orbit-3d-core" className={cn("orbit-3d-core orbit-halo-stage", className)}
      style={{ width: pixels, maxWidth: "100%", aspectRatio: "1" }}
      role="img" aria-label={`Orbit 3D Celestial Core (${mood ?? state})`}>
      <OrbitHalo size={pixels} state={state} mood={mood} watchPointer={watchPointer} aria-hidden="true" />
    </div>
  );
}

export default Orbit3DCore;
