"use client";

import React, { useEffect, useState } from "react";
import { ArrowUp, CalendarDays, MessageCircle, PenLine, UtensilsCrossed } from "lucide-react";
import { saveTold, type Opening } from "@/lib/orbit/coachOpening";
import { dayStatus, orbitIdeas, type OrbitDay } from "@/lib/orbit/startScreen";
import { todayString } from "@/lib/utils";

const ICONS = { log: UtensilsCrossed, plan: CalendarDays, ask: MessageCircle };

/** Orbit's start screen: the first thing it says today, and on phones three things to say to it. */
export default function OrbitStart({ userId, day, opening, disabled, onAsk, onFill }: {
  userId: string | null; day: OrbitDay | null; opening: Opening | null; disabled: boolean;
  onAsk: (text: string) => void; onFill: (text: string) => void;
}) {
  // The clock is read after the first render, so the server and the phone draw the same thing.
  const [now, setNow] = useState<{ today: string; hour: number } | null>(null);
  useEffect(() => setNow({ today: todayString(), hour: new Date().getHours() }), [opening]);
  const at = now ?? { today: "", hour: 12 };
  const key = opening?.key;
  useEffect(() => { if (userId && key) saveTold(userId, key, todayString(), false); }, [userId, key]);

  return (
    <div className="ob-start" data-says={opening ? true : undefined}>
      <div aria-live="polite">
        <h2 key={opening?.line}>{opening?.line ?? "Tell me anything"}</h2>
      </div>
      {opening?.replies.length ? (
        <div className="ob-replies" role="group" aria-label="Answers">
          {opening.replies.map((r) => (
            <button key={r.label} type="button" className="press press-soft" disabled={disabled} onClick={() => onAsk(r.prompt)}>{r.label}</button>
          ))}
        </div>
      ) : (
        <p>{(day && now && dayStatus(day, at.today)) || "Food, workouts, water and tasks. Just say it."}</p>
      )}
      <ul aria-label="Things to say">
        {orbitIdeas((now && day) || {}, at.today, at.hour).map((idea) => {
          const Icon = ICONS[idea.key];
          // A meal is only ever an example, so it goes into the box to be changed. A question is sent.
          const fill = idea.key === "log";
          const Mark = fill ? PenLine : ArrowUp;
          return (
            <li key={idea.key}>
              <button type="button" className="press press-soft" disabled={!fill && disabled} onClick={() => (fill ? onFill : onAsk)(idea.prompt)}>
                <i><Icon aria-hidden="true" /></i>
                <span><b>{idea.title}</b>{`“${idea.prompt}”`}</span>
                <Mark aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
