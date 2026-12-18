import { createElement, forwardRef } from "react";
import { cn } from "@/lib/utils";

/**
 * The one card surface. Three corner sizes only:
 * sm = rows and tiles, md = cards, lg = hero cards.
 * Padding is the caller's choice (pass p-* in className).
 */
export type CardTone = "surface" | "ink" | "muted" | "dashed";
export type CardSize = "sm" | "md" | "lg";

const SIZES: Record<CardSize, string> = {
  sm: "rounded-[20px]",
  md: "rounded-[24px]",
  lg: "rounded-[28px]",
};

const TONES: Record<CardTone, string> = {
  surface: "bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs",
  ink: "bg-[#191D1A] text-[#FCFBF9] dark:border dark:border-white/[0.08] shadow-[0_18px_38px_-12px_rgba(25,29,26,0.28)]",
  muted: "bg-[#EFECE4]/85 dark:bg-[#161C18] border border-[#1C1917]/[0.05] dark:border-white/[0.08]",
  dashed: "bg-[#FCFBF9] dark:bg-[#141916] border border-dashed border-[#1C1917]/20 dark:border-white/20 shadow-xs",
};

const INTERACTIVE =
  "press press-soft cursor-pointer [@media(hover:hover)]:hover:border-[#1C1917]/[0.15] dark:[@media(hover:hover)]:hover:border-white/[0.15]";

/** The card look as a class string, for elements that cannot be a <Card>. */
export function cardClass({ tone = "surface", size = "md", interactive = false }: { tone?: CardTone; size?: CardSize; interactive?: boolean } = {}) {
  return cn(SIZES[size], TONES[tone], interactive && INTERACTIVE);
}

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  as?: keyof JSX.IntrinsicElements;
  tone?: CardTone;
  size?: CardSize;
  /** Tappable card: adds press feedback and a hover border. */
  interactive?: boolean;
  /** Position in a list, for the staggered entrance. Omit for no entrance. */
  enter?: number;
}

const Card = forwardRef<HTMLElement, CardProps>(function Card(
  { as = "div", tone = "surface", size = "md", interactive = false, enter, className, style, children, ...rest },
  ref,
) {
  return createElement(
    as,
    {
      ref,
      className: cn(cardClass({ tone, size, interactive }), enter !== undefined && "rise-in", className),
      style: enter !== undefined ? ({ ...style, "--i": enter } as React.CSSProperties) : style,
      ...rest,
    },
    children,
  );
});

export default Card;
