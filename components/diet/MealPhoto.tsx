"use client";

import { useMemo, useState } from "react";
import { Utensils } from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveMealPhoto } from "@/lib/diet/dishPhotos";

/**
 * The square beside a meal: the user's own photo, else a real photo of the
 * dish, else a neutral plate tile. Never a photo of a different dish.
 * Size and corner rounding come from `className`.
 */
export default function MealPhoto({
  name,
  storedUrl,
  className,
  iconClassName = "w-5 h-5",
}: {
  name: string;
  storedUrl?: string | null;
  className?: string;
  iconClassName?: string;
}) {
  const src = useMemo(() => resolveMealPhoto(name, storedUrl), [name, storedUrl]);
  const [failed, setFailed] = useState<string | null>(null);
  const show = src && failed !== src;

  return (
    <span
      className={cn(
        "flex items-center justify-center overflow-hidden shrink-0 bg-[#EFECE4] dark:bg-[#1C221E]",
        className,
      )}
    >
      {show ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(src)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Utensils className={cn("text-[#2D6A4F] dark:text-[#6EE7B7] opacity-70", iconClassName)} aria-hidden="true" />
      )}
    </span>
  );
}
