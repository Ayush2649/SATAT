import React from "react";
import { cn } from "@/lib/utils";

export interface LogoProps {
  /** Width and height in pixels. */
  size?: number;
  className?: string;
  alt?: string;
  /** Set for logos visible as soon as the page opens. */
  priority?: boolean;
}

/**
 * The SATAT ribbon, cut from the original artwork in branding-drafts.
 *
 * A plain img on purpose: next/image only prepares 1x and 2x copies of a small
 * picture, which looks soft on phones with 3x screens.
 */
export function Logo({ size = 32, className, alt = "SATAT", priority = false }: LogoProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/satat-ribbon-192.webp"
      srcSet="/satat-ribbon-64.webp 64w, /satat-ribbon-96.webp 96w, /satat-ribbon-192.webp 192w"
      sizes={`${size}px`}
      alt={alt}
      width={size}
      height={size}
      loading={priority ? "eager" : "lazy"}
      style={{ width: size, height: size }}
      className={cn("inline-block shrink-0 select-none object-contain", className)}
    />
  );
}

export default Logo;
