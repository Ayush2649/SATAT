"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getAllTasks, getMacroGoals, getMealsSince, getUserProfile, getWorkoutSessions, historyStartDate, saved } from "@/lib/firestore";
import { isHealthSensitive } from "@/lib/health/sensitivity";
import { openingFor, readTold, saveTold, type Opening } from "@/lib/orbit/coachOpening";
import type { OrbitRecord } from "@/lib/orbit/memoryStore";
import type { OrbitDay } from "@/lib/orbit/startScreen";
import { todayString } from "@/lib/utils";

/** An opening, and when it was worked out. */
export type TimedOpening = Opening & { at: number };
const FRESH_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

async function readRecord(): Promise<OrbitRecord> {
  const res = await fetch("/api/orbit/memory", { cache: "no-store" });
  if (!res.ok) throw new Error(`memory ${res.status}`);
  const { items, promises } = await res.json();
  return { items: Array.isArray(items) ? items : [], promises: Array.isArray(promises) ? promises : [] };
}

/**
 * The person's own log, and the first thing Orbit says about it. The log shows at once from this device;
 * the opening waits for the latest, so Orbit never says something that is out of date.
 */
export function useOpening(userId: string | null, active: boolean, name: string) {
  const [day, setDay] = useState<OrbitDay | null>(null);
  const [opening, setOpening] = useState<TimedOpening | null>(null);
  const [turn, setTurn] = useState(0);
  const [nextAskAt, setNextAskAt] = useState<number | null>(null);
  const loadedAt = useRef(0);
  const who = useRef(name);
  who.current = name;
  const again = useCallback(() => setTurn((t) => t + 1), []);

  useEffect(() => { setDay(null); setOpening(null); setNextAskAt(null); loadedAt.current = 0; }, [userId]);

  useEffect(() => {
    if (!userId || !active) return;
    let stale = false;
    const kept: OrbitDay = {
      meals: saved.recentMeals(userId), sessions: saved.workouts(userId), tasks: saved.tasks(userId), goals: saved.macroGoals(userId),
    };
    if (Object.values(kept).some((v) => v !== undefined)) setDay((now) => now ?? kept);
    const log = Promise.allSettled([
      getMealsSince(userId, historyStartDate()), getWorkoutSessions(userId), getAllTasks(userId), getMacroGoals(userId),
    ]).then(([meals, sessions, tasks, goals]) => {
      const value = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : undefined);
      const fresh: OrbitDay = { meals: value(meals), sessions: value(sessions), tasks: value(tasks), goals: value(goals) };
      // A part that failed to load keeps what this device had, or is left out. It is never shown as empty.
      if (!stale) setDay({
        meals: fresh.meals ?? kept.meals, sessions: fresh.sessions ?? kept.sessions, tasks: fresh.tasks ?? kept.tasks,
        goals: fresh.goals === undefined ? kept.goals : fresh.goals,
      });
      return fresh;
    });
    const profile = saved.profile(userId);
    void Promise.all([
      log,
      readRecord().catch((): OrbitRecord => ({ items: [], promises: [] })),
      // Today keeps this copy up to date. When it is not known whether someone needs extra care, they get it.
      profile === undefined ? getUserProfile(userId).then(isHealthSensitive, () => true) : isHealthSensitive(profile),
    ]).then(([fresh, { items, promises }, gentle]) => {
      if (stale) return;
      const now = Date.now();
      const today = todayString();
      loadedAt.current = now;
      const said = openingFor({ log: fresh, promises, memories: items, told: readTold(userId), gentle, name: who.current, now, today, hour: new Date().getHours() });
      setOpening(said && { ...said, at: now });
      const ahead = promises.map((p) => p.askAt).filter((at) => at > now);
      setNextAskAt(ahead.length ? Math.min(...ahead) : null);
    });
    return () => { stale = true; };
  }, [userId, active, turn]);

  // Left open, Orbit still asks on time.
  useEffect(() => {
    const wait = nextAskAt === null ? Infinity : nextAskAt - Date.now();
    if (!active || wait > DAY_MS) return;
    const timer = setTimeout(again, Math.max(0, wait) + 1000);
    return () => clearTimeout(timer);
  }, [nextAskAt, active, again]);

  // Back after a while: the day may have moved on.
  useEffect(() => {
    if (!active) return;
    const back = () => {
      if (document.visibilityState !== "visible" || !loadedAt.current) return;
      if (Date.now() - loadedAt.current > FRESH_MS || (nextAskAt !== null && nextAskAt <= Date.now())) again();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [active, nextAskAt, again]);

  /** Orbit has said it. Once it is part of the chat, it is not asked again. */
  const settle = useCallback((said: TimedOpening) => {
    if (userId && said.key) saveTold(userId, said.key, todayString(), true);
    if (said.promiseId) {
      void fetch("/api/orbit/memory", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: said.promiseId }), keepalive: true,
      }).catch(() => { /* it stays quiet on this device, and runs out by itself */ });
    }
    setOpening(null);
  }, [userId]);

  return { day, opening, again, settle };
}
