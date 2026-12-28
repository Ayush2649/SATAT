import React from "react";
import { cn } from "@/lib/utils";
import { MARK_CORE, MARK_DOT, MARK_HEIGHT, MARK_RIBBON, MARK_WIDTH } from "@/lib/brand/mark";

export interface LogoProps {
  /** Optical size in pixels. The mark is wide, so it draws a little wider and shorter than this. */
  size?: number;
  className?: string;
  alt?: string;
}

/**
 * The SATAT loop, drawn inline so it is sharp on every screen, needs no download
 * and changes colour with the theme (see .satat-mark in app/globals.css).
 */
export function Logo({ size = 32, className, alt = "SATAT" }: LogoProps) {
  const width = Math.round(size * 1.25);
  return (
    <svg
      viewBox={`0 0 ${MARK_WIDTH} ${MARK_HEIGHT}`}
      width={width}
      height={Math.round((width * MARK_HEIGHT) / MARK_WIDTH)}
      role="img"
      aria-label={alt}
      className={cn("satat-mark inline-block shrink-0 select-none", className)}
    >
      <path className="satat-mark-core" d={MARK_CORE} />
      <path className="satat-mark-ribbon" d={MARK_RIBBON} />
      <circle className="satat-mark-dot" {...MARK_DOT} />
    </svg>
  );
}

export default Logo;
