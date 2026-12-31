"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Check, ChevronLeft, ChevronRight, Dumbbell, Flame, SquareCheckBig, Utensils, X } from "lucide-react";
import DayRing from "@/components/landing/mobile/DayRing";
import { OrbitHalo, type OrbitMood } from "@/components/orbit/OrbitHalo";
import MealPhoto from "@/components/diet/MealPhoto";
import StepsCard, { STEPS_UPDATED, fetchDaySteps } from "@/components/dashboard/StepsCard";
import WaterCard from "@/components/dashboard/WaterCard";
import DayDone from "@/components/dashboard/today/DayDone";
import {
  cap, dayMarks, dayRows, foodArcs, isFullDay, mealsBySlot, monthDays, nextStep, orbitLine, ringParts, shiftMonth, sortTasks, MAIN_MEALS,
} from "@/components/dashboard/today/dayPlan";
import { UNKNOWN, formatDayLong, shownNumber, type TodayUnknowns } from "@/components/dashboard/todayData";
import { useToast } from "@/components/ui/Toast";
import { getProjects, historyStartDate, saved } from "@/lib/firestore";
import { plural } from "@/lib/plural";
import { openTellOrbit } from "@/lib/orbit/handoff";
import { haptic } from "@/lib/ui/haptics";
import { HEADER_SLOT_ID } from "@/lib/ui/headerSlot";
import { cn } from "@/lib/utils";
import { workoutProgress } from "@/lib/workouts/activeWorkout";
import type { HomeWorkout } from "@/lib/workouts/homeWorkout";
import type { WorkoutDraft } from "@/lib/workouts/draft";
import type { MacroGoals, MealEntry, Project, Task, WorkoutSession } from "@/types";

const TASKS_SHOWN = 6;
const TIP_KEY = "satat:today-tip-hidden";
const TIP_REST_MS = 7 * 86_400_000;
const PLATE_PHOTO = "/dishes/north-indian-thali.webp";
/** Behind the workout card when no plan says which workout is today's. */
const GYM_PHOTO = "/photos/train-gym-lg.webp";

interface Props {
  date: string;
  today: string;
  userId?: string;
  greeting: string;
  firstName: string;
  streakDays: number;
  meals: MealEntry[];
  session?: WorkoutSession;
  tasks: Task[];
  totals: { cal: number; p: number; c: number; f: number };
  goals: MacroGoals;
  goalIsDefault: boolean;
  /** False for someone who should not be shown calorie targets. */
  showTargets: boolean;
  unknown: TodayUnknowns;
  upNext: HomeWorkout | null;
  openWorkout: WorkoutDraft | null;
  workoutTitle: string;
  workoutCover: string | null;
  allMeals: MealEntry[];
  allSessions: WorkoutSession[];
  allTasks: Task[];
  onPickDate: (date: string) => void;
  onToggleTask: (id: string, status: string) => void;
  taskToggleLabel: (title: string, status: string) => string;
}

/** Today on phones: Orbit and the three rings, the next thing to do, then the day in detail. */
export default function PhoneToday(props: Props) {
  const {
    date, today, userId, greeting, firstName, streakDays, meals, session, tasks, totals, goals, goalIsDefault, showTargets,
    unknown, upNext, openWorkout, workoutTitle, workoutCover, allMeals, allSessions, allTasks, onPickDate, taskToggleLabel,
  } = props;
  const { toast } = useToast();
  const isToday = date === today;
  const hour = new Date().getHours();
  const bySlot = useMemo(() => mealsBySlot(meals), [meals]);
  const pending = tasks.filter((t) => t.status !== "completed");
  const open = isToday && !session && upNext?.kind === "continue" && openWorkout && !openWorkout.editingSessionId ? workoutProgress(openWorkout.exercises) : null;
  const day = {
    meals: MAIN_MEALS.filter((s) => bySlot[s].length > 0).length,
    move: session ? 1 : open && open.total > 0 ? Math.min(0.95, open.done / open.total) : 0,
    tasksDone: tasks.length - pending.length,
    tasksTotal: tasks.length,
  };
  const rings = ringParts(day);
  const missing = unknown.meals || unknown.sessions || unknown.tasks;
  const full = !missing && isFullDay(day);
  const next = nextStep({ hour, logged: bySlot, moved: !!session, workoutOpen: upNext?.kind === "continue", pending });
  const line = orbitLine({ day, next, hour, isToday, unknown: missing, logged: meals.length > 0 || !!session || day.tasksDone > 0 || day.move > 0 });
  const mood: OrbitMood = !missing && rings.eat + rings.move + rings.do > 1.6 ? "happy" : "idle";

  // The rings may be off screen when a task is ticked, so the count is said as well.
  const onToggleTask = (id: string, status: string) => {
    props.onToggleTask(id, status);
    if (status === "completed") return;
    const done = day.tasksDone + 1;
    toast(done === tasks.length ? "Every task done" : `${done} of ${plural(tasks.length, "task")} done`, "success", { durationMs: 2200 });
  };

  const steps = useSteps(date);
  const important = pending.filter((t) => t.priority === "high").length;
  const protein = `${shownNumber(totals.p, unknown.meals)} g protein`;
  const goalRings = [
    {
      label: "Eat", icon: Utensils, href: "/dashboard/diet", value: unknown.meals ? 0 : rings.eat,
      main: unknown.meals ? UNKNOWN : `${day.meals} of ${MAIN_MEALS.length} meals`, small: protein,
    },
    {
      label: "Move", icon: Dumbbell, href: upNext?.href ?? "/dashboard/workout", value: unknown.sessions ? 0 : rings.move,
      main: unknown.sessions ? UNKNOWN : session ? "Done" : open ? `${open.done} of ${open.total} sets` : isToday ? "Not yet" : "No workout",
      small: !steps ? "" : `${steps.toLocaleString("en-IN")} steps`,
    },
    {
      label: "Do", icon: SquareCheckBig, href: "/dashboard/tasks", value: unknown.tasks ? 0 : rings.do,
      main: unknown.tasks ? UNKNOWN : tasks.length ? `${day.tasksDone} of ${plural(tasks.length, "task")}` : "No tasks",
      small: unknown.tasks || !tasks.length ? "" : !pending.length ? "all clear" : important ? `${important} important` : `${pending.length} left`,
    },
  ];

  return (
    <div className="td">
      <HeaderStreak days={unknown.history ? null : streakDays} />
      {!isToday && (
        <div className="td-past">
          <span>{formatDayLong(date)}</span>
          <button type="button" className="press" onClick={() => onPickDate(today)}>Back to today</button>
        </div>
      )}

      <section className="td-hero" aria-label={isToday ? "Your day so far" : formatDayLong(date)}>
        <h1>{greeting}{firstName && <>, <i>{firstName}</i></>}</h1>
        <div className="td-talk">
          <button type="button" className="press" aria-label="Talk to Orbit" onClick={openTellOrbit}>
            <OrbitHalo size={164} mood={mood} watchPointer aria-hidden="true" />
          </button>
          <button type="button" className="td-bubble press" key={line} onClick={openTellOrbit}>{line}</button>
        </div>
        <div className="td-goals">
          {goalRings.map((g) => <GoalRing key={g.label} {...g} />)}
        </div>
      </section>

      {isToday && !missing && next && next.kind !== "workout" && !full && (
        <NextCard
          next={next} hour={hour}
          proteinLeft={showTargets && !unknown.goals ? Math.max(0, Math.round(goals.proteinG - totals.p)) : 0}
          tasksLeft={pending.length} onDone={(t) => onToggleTask(t.id, t.status)}
        />
      )}
      {isToday && !session && !unknown.sessions && <WorkoutCard upNext={upNext} title={workoutTitle} photo={workoutCover ?? GYM_PHOTO} />}

      <div className="td-sec"><h2>{isToday ? "Food today" : "Food"}</h2><Link href="/dashboard/diet">Open Fuel<ChevronRight aria-hidden="true" /></Link></div>
      <FoodCard totals={totals} goals={goals} unknown={unknown} showTargets={showTargets} goalIsDefault={goalIsDefault} />

      {isToday && !full && <OrbitTip />}

      <div className="td-sec"><h2>{isToday ? "Your day" : "That day"}</h2></div>
      <DayList {...{ date, isToday, meals, session, unknown, next, upNext, workoutTitle, workoutCover }} />

      <div className="td-sec"><h2>To do</h2><Link href="/dashboard/tasks">Open Plan<ChevronRight aria-hidden="true" /></Link></div>
      <TaskList key={date} {...{ tasks, userId, unknown: unknown.tasks, isToday, onToggleTask, taskToggleLabel }} />

      <Month {...{ date, today, allMeals, allSessions, allTasks, onPickDate }} unavailable={unknown.history} streakDays={streakDays} />

      <WaterCard date={date} isToday={isToday} userId={userId} look="glasses" />
      <div className="td-gap"><StepsCard date={date} isToday={isToday} userId={userId} /></div>

      <DayDone show={isToday && full && !unknown.any} date={today} userId={userId} streakDays={streakDays} />
    </div>
  );
}

/** The streak sits in the phone header, beside the bell. Tapping it goes to the month. */
function HeaderStreak({ days }: { days: number | null }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(HEADER_SLOT_ID)), []);
  if (!slot) return null;
  return createPortal(
    <button
      type="button" className="td-streak press"
      aria-label={days === null ? "Streak couldn't be loaded" : `${days} day streak. Show the month`}
      onClick={() => document.getElementById("today-month")?.scrollIntoView({ behavior: "smooth", block: "center" })}
    >
      <Flame aria-hidden="true" />{days ?? UNKNOWN}
    </button>,
    slot,
  );
}

/** The day's steps for the Move ring, or null while loading and when they could not be read. */
function useSteps(date: string): number | null {
  const [steps, setSteps] = useState<number | null>(null);
  useEffect(() => {
    let stale = false;
    setSteps(null);
    const load = () => fetchDaySteps(date).then((s) => { if (!stale) setSteps(s.status === "ready" ? s.steps : null); });
    void load();
    window.addEventListener(STEPS_UPDATED, load);
    return () => { stale = true; window.removeEventListener(STEPS_UPDATED, load); };
  }, [date]);
  return steps;
}

/** Fills from empty when the screen opens, then moves from where it was. */
function useGrown() {
  const [grown, setGrown] = useState(false);
  useEffect(() => { const f = requestAnimationFrame(() => setGrown(true)); return () => cancelAnimationFrame(f); }, []);
  return grown;
}

function GoalRing({ label, icon: Icon, href, value, main, small }: {
  label: string; icon: typeof Utensils; href: string; value: number; main: string; small: string;
}) {
  const grown = useGrown();
  const closed = value >= 1;
  const Mark = closed ? Check : Icon;
  return (
    <Link href={href} className={cn("td-goal press", `td-${label.toLowerCase()}`)} data-full={closed} aria-label={[label, main, small].filter(Boolean).join(", ")}>
      <span className="td-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle className="t" cx="50" cy="50" r="44.5" />
          <circle className="f" cx="50" cy="50" r="44.5" pathLength={100} transform="rotate(-90 50 50)"
            style={{ strokeDashoffset: 100 - (grown ? value * 100 : 0), opacity: value > 0 ? 1 : 0 }} />
        </svg>
        <span><Mark key={String(closed)} className={closed ? "icon-in" : undefined} aria-hidden="true" /></span>
      </span>
      <b>{label}</b>
      <strong>{main}</strong>
      <small>{small || "\u00a0"}</small>
    </Link>
  );
}

/** A photo on the right that fades into the dark card. */
function CardPhoto({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img key={src} src={src} alt="" decoding="async" onError={(e) => { e.currentTarget.style.display = "none"; }} />;
}

/** Today's workout, on screen until it is done. */
function WorkoutCard({ upNext, title, photo }: { upNext: HomeWorkout | null; title: string; photo: string }) {
  return (
    <section className="td-next" aria-label="Today’s workout">
      <CardPhoto src={photo} />
      <div>
        <span>{upNext?.kind === "continue" ? "In progress" : "Today’s workout"}</span>
        <h2>{title}</h2>
        <p>{upNext?.subtitle ?? "Pick a saved one, or build your own."}</p>
        <Link href={upNext?.href ?? "/dashboard/workout"} className="td-main press">{upNext?.cta ?? "Start workout"}</Link>
      </div>
    </section>
  );
}

function NextCard({ next, hour, proteinLeft, tasksLeft, onDone }: {
  next: Exclude<NonNullable<ReturnType<typeof nextStep>>, { kind: "workout" }>; hour: number;
  proteinLeft: number; tasksLeft: number; onDone: (task: Task) => void;
}) {
  if (next.kind === "task") {
    return (
      <section className="td-next" aria-label="Next">
        <div>
          <span>{tasksLeft > 1 ? `${tasksLeft} tasks left` : "The last one"}</span>
          <h2>{next.task.title}</h2>
          <button type="button" className="td-main press" onClick={() => onDone(next.task)}><Check aria-hidden="true" />Mark done</button>
        </div>
      </section>
    );
  }
  return (
    <section className="td-next" aria-label="Next">
      <CardPhoto src={PLATE_PHOTO} />
      <div>
        <span>Next</span>
        <h2>Log your {next.slot}</h2>
        <p>{next.slot === "dinner" && hour >= 17 && proteinLeft > 0 ? `${proteinLeft} g protein still to go.` : "One photo of your plate is enough."}</p>
        <Link href="/dashboard/diet?action=scan" className="td-main press"><Camera aria-hidden="true" />Scan meal</Link>
      </div>
    </section>
  );
}

const MACROS = [["p", "Protein", "proteinG"], ["c", "Carbs", "carbsG"], ["f", "Fat", "fatG"]] as const;

function FoodCard({ totals, goals, unknown, showTargets, goalIsDefault }: Pick<Props, "totals" | "goals" | "unknown" | "showTargets" | "goalIsDefault">) {
  const grown = useGrown();
  const target = showTargets && !unknown.goals;
  const eaten = Math.round(totals.cal);
  const left = goals.calories - eaten;
  const fill = unknown.meals || eaten <= 0 ? 0 : target ? eaten / Math.max(1, goals.calories) : 1;
  const [big, small] = unknown.meals || (showTargets && unknown.goals)
    ? [shownNumber(eaten, unknown.meals), unknown.meals ? "couldn’t load" : "kcal eaten"]
    : !target ? [eaten.toLocaleString(), "kcal eaten"]
    : left >= 0 ? [left.toLocaleString(), "kcal left"] : [(-left).toLocaleString(), "kcal over"];
  return (
    <Link href="/dashboard/diet" className="td-card td-food press press-soft">
      <span className="td-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="t" cx="60" cy="60" r="53" />
          {foodArcs(totals, grown ? fill : 0).map((a) => (
            <circle key={a.key} className={`f td-${a.key}`} cx="60" cy="60" r="53" pathLength={100} transform="rotate(-90 60 60)"
              style={{ strokeDasharray: `${a.len} 200`, strokeDashoffset: -a.from, opacity: a.len > 0 ? 1 : 0 }} />
          ))}
        </svg>
        <span><b>{big}</b>{small}</span>
      </span>
      <span className="td-rows">
        {MACROS.map(([k, label, goalKey]) => (
          <span key={k}>
            <i className={`td-${k}`} />{label}
            <span><b>{shownNumber(totals[k], unknown.meals)}</b>{target ? ` of ${Math.round(goals[goalKey])} g` : " g"}</span>
          </span>
        ))}
        {target && goalIsDefault && <small>Using default goals</small>}
      </span>
    </Link>
  );
}

/** Orbit's offer to log several things at once. Closing it hides it for a week. */
function OrbitTip() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try { setShow(Date.now() - Number(localStorage.getItem(TIP_KEY) ?? 0) > TIP_REST_MS); } catch { setShow(true); }
  }, []);
  if (!show) return null;
  const hide = () => {
    setShow(false);
    try { localStorage.setItem(TIP_KEY, String(Date.now())); } catch { /* storage unavailable */ }
  };
  return (
    <section className="td-tip" aria-label="From Orbit">
      <OrbitHalo size={62} aria-hidden="true" />
      <div>
        <p>Did a few things already? <b>Tell me in one sentence</b> and I’ll log all of them.</p>
        <button type="button" className="press" onClick={openTellOrbit}>Tell Orbit</button>
      </div>
      <button type="button" className="td-tip-x" aria-label="Not now" onClick={hide}><X aria-hidden="true" /></button>
    </section>
  );
}

const clock = (at: number) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

function DayList({ date, isToday, meals, session, unknown, next, upNext, workoutTitle, workoutCover }: Pick<Props, "date" | "meals" | "session" | "unknown" | "upNext" | "workoutTitle" | "workoutCover"> & {
  isToday: boolean; next: ReturnType<typeof nextStep>;
}) {
  if (unknown.meals || unknown.sessions) return <p role="status" className="td-card td-empty">Couldn’t load this day. Use Retry above.</p>;
  const rows = dayRows({ date, meals, session, showOpen: isToday });
  if (!rows.length) return <p className="td-card td-empty">No meals or workout were logged.</p>;
  return (
    <ul className="td-card td-list">
      {rows.map((row) => {
        const isMeal = row.kind === "meal";
        const done = isMeal ? row.meals.length > 0 : !!session;
        const upcoming = !done && (isMeal ? next?.kind === "meal" && next.slot === row.slot : next?.kind === "workout");
        const kcal = isMeal ? Math.round(row.meals.reduce((a, m) => a + (m.macros?.calories || 0), 0)) : 0;
        const protein = isMeal ? Math.round(row.meals.reduce((a, m) => a + (m.macros?.proteinG || 0), 0)) : 0;
        const waiting = upcoming ? "Up next" : "Not logged yet";
        const detail = isMeal
          ? done ? `${kcal.toLocaleString()} kcal, ${protein} g protein` : waiting
          : done
            ? [session?.durationMinutes ? `${session.durationMinutes} min` : "", session?.exercises?.length ? plural(session.exercises.length, "exercise") : ""].filter(Boolean).join(", ") || "Done"
            : upNext?.kind === "continue" ? "In progress" : waiting;
        const href = isMeal ? (done ? "/dashboard/diet" : "/dashboard/diet?action=scan") : (upNext?.href ?? "/dashboard/workout");
        const first = isMeal ? row.meals[0] : undefined;
        return (
          <li key={isMeal ? row.slot : "workout"} data-state={done ? "done" : upcoming ? "next" : "open"} className={isMeal ? "td-eat" : "td-move"}>
            <Link href={href}>
              <span className="td-when">{done && row.time ? clock(row.time) : ""}</span>
              <i>{done && <Check aria-hidden="true" />}</i>
              <span className="td-what"><b>{isMeal ? cap(row.slot) : workoutTitle}</b><span>{detail}</span></span>
              {first ? (
                <MealPhoto name={first.name} storedUrl={first.photoUrl || first.imageUrl} className="w-11 h-11 rounded-[14px]" />
              ) : done && workoutCover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={workoutCover} alt="" loading="lazy" />
              ) : <ChevronRight aria-hidden="true" />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function TaskList({ tasks, userId, unknown, isToday, onToggleTask, taskToggleLabel }: Pick<Props, "tasks" | "userId" | "onToggleTask" | "taskToggleLabel"> & { unknown: boolean; isToday: boolean }) {
  const [projects, setProjects] = useState<Project[]>(() => (userId && saved.projects(userId)) || []);
  useEffect(() => {
    if (!userId) return;
    let stale = false;
    // Only the project's name and colour depend on this, so a failure is quiet.
    getProjects(userId).then((p) => { if (!stale) setProjects(p); }).catch(() => {});
    return () => { stale = true; };
  }, [userId]);
  const [popped, setPopped] = useState("");
  // The order stays as it was when the list opened, so a ticked task does not jump away under the finger.
  const order = useRef<string[]>([]);
  const list = useMemo(() => {
    const known = new Set(order.current);
    const kept = order.current.map((id) => tasks.find((t) => t.id === id)).filter((t): t is Task => !!t);
    const all = [...kept, ...sortTasks(tasks.filter((t) => !known.has(t.id)))];
    order.current = all.map((t) => t.id);
    return all;
  }, [tasks]);

  if (unknown) return <p role="status" className="td-card td-empty">Couldn’t load your tasks. Use Retry above.</p>;
  if (!list.length) {
    return isToday
      ? <Link href="/dashboard/tasks?action=new" className="td-card td-empty press press-soft">Nothing planned. <b>Add a task</b></Link>
      : <p className="td-card td-empty">No tasks that day.</p>;
  }
  const more = list.length - TASKS_SHOWN;
  return (
    <ul className="td-card td-tasks">
      {list.slice(0, TASKS_SHOWN).map((t) => {
        const done = t.status === "completed";
        const project = projects.find((p) => p.id === t.projectId);
        return (
          <li key={t.id}>
            <button
              type="button" className={cn("td-tick", done && popped === t.id && "pop")} aria-pressed={done} aria-label={taskToggleLabel(t.title, t.status)}
              onClick={() => { if (!done) { haptic("success"); setPopped(t.id); } onToggleTask(t.id, t.status); }}
            ><i><Check aria-hidden="true" /></i></button>
            <Link href="/dashboard/tasks">
              <b data-done={done}>{t.title}</b>
              {(project || (t.priority === "high" && !done)) && (
                <span>
                  {project && <span><i style={{ background: project.color }} />{project.name}</span>}
                  {t.priority === "high" && !done && <em>Important</em>}
                </span>
              )}
            </Link>
          </li>
        );
      })}
      {more > 0 && <li><Link href="/dashboard/tasks" className="td-more">{more} more in Plan<ChevronRight aria-hidden="true" /></Link></li>}
    </ul>
  );
}

/** A small Eat, Move, Do ring for every day. Tapping a day opens it. */
function Month({ date, today, allMeals, allSessions, allTasks, onPickDate, unavailable, streakDays }: Pick<Props, "date" | "today" | "allMeals" | "allSessions" | "allTasks" | "onPickDate" | "streakDays"> & { unavailable: boolean }) {
  const [month, setMonth] = useState(date.slice(0, 7));
  useEffect(() => setMonth(date.slice(0, 7)), [date]);
  const marks = useMemo(() => dayMarks(allMeals, allSessions, allTasks), [allMeals, allSessions, allTasks]);
  const { blanks, dates, name } = monthDays(month);
  const oldest = historyStartDate().slice(0, 7);
  const pick = (d: string) => {
    onPickDate(d);
    document.querySelector(".app-shell-content")?.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <section id="today-month" aria-label={`${name}, one ring a day`}>
      <div className="td-sec">
        <h2>{name}{month.slice(0, 4) !== today.slice(0, 4) && ` ${month.slice(0, 4)}`}</h2>
        <div className="td-months">
          {!unavailable && streakDays > 1 && month === today.slice(0, 7) && <span>{streakDays} days in a row</span>}
          <button type="button" aria-label="Month before" disabled={month <= oldest} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" aria-label="Month after" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight aria-hidden="true" /></button>
        </div>
      </div>
      {unavailable ? <p role="status" className="td-card td-empty">Couldn’t load your history. Use Retry above.</p> : (
        <div className="td-card td-month">
          <div>
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} aria-hidden="true">{d}</span>)}
            {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} aria-hidden="true" />)}
            {dates.map((d) => {
              const m = marks.get(d) ?? { e: 0, m: 0, d: 0 };
              const did = [m.e && "food", m.m && "workout", m.d && "tasks"].filter(Boolean).join(", ");
              return (
                <button
                  key={d} type="button" disabled={d > today} aria-pressed={d === date} aria-current={d === today ? "date" : undefined}
                  aria-label={`${formatDayLong(d)}: ${did || "nothing logged"}`} onClick={() => pick(d)}
                ><DayRing e={m.e} m={m.m} d={m.d} day={Number(d.slice(8))} /></button>
              );
            })}
          </div>
          <p>{["Eat", "Move", "Do"].map((l) => <span key={l}><i className={`td-${l.toLowerCase()}`} />{l}</span>)}</p>
        </div>
      )}
    </section>
  );
}
