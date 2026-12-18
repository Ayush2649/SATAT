"use client";

import Link from "next/link";
import { forwardRef } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic, type HapticKind } from "@/lib/ui/haptics";

/**
 * The one button for the app: pill shape, 44px touch target, press feedback.
 * Give it `href` and it renders a link that looks the same.
 */
export type ButtonVariant = "primary" | "accent" | "ink" | "soft" | "quiet" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const BASE =
  "press relative inline-flex items-center justify-center gap-1.5 rounded-full font-bold whitespace-nowrap select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed aria-disabled:opacity-50";

const SIZES: Record<ButtonSize, string> = {
  sm: "min-h-11 px-4 text-xs",
  md: "min-h-12 px-5 text-sm",
};

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-[#2D6A4F] text-white hover:bg-[#24573F]",
  accent: "bg-[#C94A38] text-white hover:bg-[#B23D2D]",
  // Dark mode: a near-black pill vanishes on dark cards, so ink turns green there.
  ink: "bg-[#191D1A] text-[#FCFBF9] hover:bg-[#262B27] dark:bg-[#2D6A4F] dark:hover:bg-[#24573F]",
  soft: "bg-[#EFECE4] text-[#1C1917] hover:bg-[#E2DDD2] dark:bg-[#1E2621] dark:text-[#F4F1EA] dark:hover:bg-[#26322B]",
  quiet:
    "border border-[#1C1917]/15 dark:border-white/15 text-[#1C1917] dark:text-[#F4F1EA] hover:bg-[#1C1917]/[0.04] dark:hover:bg-white/[0.06]",
  ghost: "text-[#57534E] dark:text-[#9CA39E] hover:text-[#1C1917] dark:hover:text-white hover:bg-[#1C1917]/[0.04] dark:hover:bg-white/[0.06]",
  danger: "bg-[#C94A38]/10 text-[#B8432F] dark:text-[#F08A7A] hover:bg-[#C94A38]/20",
};

/** The button look as a class string, for elements that cannot be a <Button>. */
export function buttonClass({ variant = "primary", size = "sm" }: { variant?: ButtonVariant; size?: ButtonSize } = {}) {
  return cn(BASE, SIZES[size], VARIANTS[variant]);
}

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and blocks clicks. */
  loading?: boolean;
  /** Light vibration on tap (Android). */
  haptics?: HapticKind | boolean;
  /** Change this to a new non-zero value when the action succeeds; the button pulses once. */
  pulse?: number;
  className?: string;
  children?: React.ReactNode;
}

type AsButton = CommonProps & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, keyof CommonProps> & { href?: undefined };
type AsLink = CommonProps & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, keyof CommonProps | "href"> & { href: string };
export type ButtonProps = AsButton | AsLink;

const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(function Button(props, ref) {
  const { variant = "primary", size = "sm", loading = false, haptics, pulse, className, children, ...rest } = props;
  const classes = cn(buttonClass({ variant, size }), className);
  const buzz = () => {
    if (haptics) haptic(haptics === true ? "tap" : haptics);
  };

  if (typeof rest.href === "string") {
    const { href, onClick, ...anchor } = rest as AsLink;
    return (
      <Link
        ref={ref as React.Ref<HTMLAnchorElement>}
        href={href}
        className={classes}
        onClick={(e) => {
          buzz();
          onClick?.(e);
        }}
        {...anchor}
      >
        {children}
      </Link>
    );
  }

  const { type = "button", disabled, onClick, ...button } = rest as AsButton;
  return (
    <button
      ref={ref as React.Ref<HTMLButtonElement>}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes}
      onClick={(e) => {
        buzz();
        onClick?.(e);
      }}
      {...button}
    >
      {loading && <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
      {children}
      {pulse ? <span key={pulse} aria-hidden="true" className="confirm-pulse" /> : null}
    </button>
  );
});

export default Button;
