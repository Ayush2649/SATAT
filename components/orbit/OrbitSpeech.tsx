"use client";

import React, { useEffect, useRef, useState } from "react";
import { MarkdownText } from "@/components/ui/MarkdownText";
import { speechSteps } from "@/lib/orbit/speech";

/** Orbit's words. While `live`, they arrive one by one; a tap shows the rest at once. */
export default function OrbitSpeech({ text, live, onGrow, onDone }: { text: string; live: boolean; onGrow: () => void; onDone: () => void }) {
  const [end, setEnd] = useState(0);
  const calls = useRef({ onGrow, onDone });
  calls.current = { onGrow, onDone };

  useEffect(() => {
    if (!live) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { calls.current.onDone(); return; }
    const steps = speechSteps(text);
    let timer: ReturnType<typeof setTimeout>;
    // Each word has its own due time, so a phone that falls behind catches up instead of dragging on.
    let due = performance.now();
    const next = (i: number) => {
      if (i >= steps.length) { calls.current.onDone(); return; }
      due += steps[i].wait;
      timer = setTimeout(() => {
        let last = i;
        while (last + 1 < steps.length && due + steps[last + 1].wait <= performance.now()) due += steps[++last].wait;
        setEnd(steps[last].end);
        next(last + 1);
      }, Math.max(0, due - performance.now()));
    };
    next(0);
    return () => clearTimeout(timer);
  }, [text, live]);
  useEffect(() => { if (live && end) calls.current.onGrow(); }, [live, end]);

  if (!live) return <div className="orbit-chat-response"><MarkdownText text={text} /></div>;
  return (
    <div className="orbit-chat-response" onClick={onDone}>
      {/* A screen reader hears the whole reply once, not every word as it lands. */}
      <span className="sr-only">{text.replace(/[*_`#|]/g, "")}</span>
      <div aria-hidden="true"><MarkdownText text={text.slice(0, end)} /></div>
    </div>
  );
}
