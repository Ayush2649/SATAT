"use client";

import { useState } from "react";
import Image from "next/image";
import { User } from "lucide-react";

/** Profile photo with a fallback when there is none or it fails to load. */
export default function ProfileAvatar({ image, name }: { image?: string | null; name?: string | null }) {
  const [failed, setFailed] = useState(false);
  const initial = name?.trim().charAt(0).toUpperCase();

  if (image && !failed) {
    return (
      <Image
        src={image}
        alt=""
        width={56}
        height={56}
        onError={() => setFailed(true)}
        className="w-14 h-14 rounded-2xl shrink-0 object-cover border border-[#1C1917]/10 dark:border-white/10 shadow-xs"
      />
    );
  }

  return (
    <div
      aria-hidden
      className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 text-lg font-bold bg-[#2D6A4F]/10 dark:bg-[#1E4D38]/40 text-[#2D6A4F] dark:text-[#34D399] border border-[#2D6A4F]/20"
    >
      {initial || <User className="w-6 h-6" />}
    </div>
  );
}
