"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, X } from "lucide-react";
import { Orbit3DCore } from "@/components/orbit/Orbit3DCore";
import { useSheetControls } from "@/components/ui/Sheet";
import { cn } from "@/lib/utils";
import { askOrbitHref, nextTip, tipClosed, tipShown, type OrbitTip } from "@/lib/workouts/orbitTips";

/** Opens Orbit with the question already typed. The user sends it, so nothing is used up by a stray tap. */
export function AskOrbit({ question, children, className }: { question: string; children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const { releaseHistory } = useSheetControls();
  return (
    <button
      type="button"
      onClick={() => { releaseHistory(); router.push(askOrbitHref(question)); }}
      className={cn("ask-orbit press", className)}
    >
      <Orbit3DCore size={26} />
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
    </button>
  );
}

/** A small pop-up from Orbit: at most once a day, and never again after it is closed twice. */
export function OrbitTipPopup({ userId, ready, today }: { userId: string; ready: boolean; today: string }) {
  const router = useRouter();
  const [tip, setTip] = useState<OrbitTip | null>(null);

  useEffect(() => {
    if (!ready || !userId) { setTip(null); return; }
    // On a very short screen it would sit on the Start button.
    if (window.innerHeight < 640) return;
    const due = nextTip(userId, today);
    if (!due) return;
    const timer = setTimeout(() => { setTip(due); tipShown(userId, today); }, 2200);
    return () => clearTimeout(timer);
  }, [ready, userId, today]);

  if (!tip) return null;
  const close = () => { tipClosed(userId); setTip(null); };
  return (
    <aside aria-label="Tip from Orbit" className="orbit-tip">
      <Orbit3DCore size={44} mood="encouraging" />
      <div className="min-w-0 flex-1">
        <p className="orbit-tip-text">{tip.text}</p>
        <button type="button" onClick={() => { setTip(null); router.push(askOrbitHref(tip.question)); }} className="orbit-tip-ask press">
          Ask Orbit
        </button>
      </div>
      <button type="button" onClick={close} aria-label="Close tip" className="orbit-tip-close press">
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
