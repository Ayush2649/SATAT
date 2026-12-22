"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { OrbitHalo, type OrbitMood } from "./OrbitHalo";

export type { OrbitMood } from "./OrbitHalo";
export { ORBIT_MOODS } from "./OrbitHalo";

export type OrbitState = "idle" | "thinking" | "responding" | "success" | "error" | "active";

export interface OrbitIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
  className?: string;
  animated?: boolean;
  state?: OrbitState;
  mood?: OrbitMood;
}

/** Stable public aliases for the shared, approved Halo identity. */
export function OrbitIcon({ size = 24, className, animated, state = "idle", mood, ...props }: OrbitIconProps) {
  const activeState = animated && state === "idle" ? "thinking" : state;
  return <OrbitHalo size={size} state={activeState} mood={mood} animated={animated !== false}
    className={cn("orbit-mark", `orbit-mark--${activeState}`, className)} {...props} />;
}

export { OrbitLivingOrb } from "./OrbitLivingOrb";
export { Orbit3DCore } from "./Orbit3DCore";
export { OrbitLauncherBadge } from "./OrbitLauncherBadge";
export const OrbitMark = OrbitIcon;
export default OrbitIcon;
