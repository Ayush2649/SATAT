"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import { useSheet } from "@/lib/useSheet";
import { haptic } from "@/lib/ui/haptics";

const KEY = "satat:day-done";

/** The reward for closing all three rings. Shown once for each day. */
export default function DayDone({ show, date, userId, streakDays }: { show: boolean; date: string; userId?: string; streakDays: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!show || !userId || !window.matchMedia("(max-width: 1023px)").matches) return;
    const mark = `${userId}:${date}`;
    try {
      if (localStorage.getItem(KEY) === mark) return;
    } catch {
      return; // without storage it would come back on every visit
    }
    // A short wait lets the last ring be seen closing first.
    const timer = setTimeout(() => {
      try { localStorage.setItem(KEY, mark); } catch { return; }
      haptic("success");
      setOpen(true);
    }, 1100);
    return () => clearTimeout(timer);
  }, [show, date, userId]);
  if (!open) return null;
  return createPortal(<Moment streakDays={streakDays} onClose={() => setOpen(false)} />, document.body);
}

function Moment({ streakDays, onClose }: { streakDays: number; onClose: () => void }) {
  useSheet(onClose);
  return (
    <section className="td-done" role="dialog" aria-modal="true" aria-labelledby="day-done-title">
      <div>
        <OrbitHalo size={196} mood="celebrating" aria-hidden="true" />
        <h1 id="day-done-title">Whole day, done.</h1>
        <p>You ate, you moved, and you finished what you planned.</p>
        <ul>
          {["Eat", "Move", "Do"].map((l, i) => (
            <li key={l} className={`td-${l.toLowerCase()}`} style={{ "--i": i } as React.CSSProperties}><i><Check aria-hidden="true" /></i>{l}</li>
          ))}
        </ul>
        {streakDays > 1 && <strong>{streakDays} days in a row</strong>}
      </div>
      <button type="button" data-autofocus className="press" onClick={onClose}>Continue</button>
    </section>
  );
}
