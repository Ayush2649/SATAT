"use client";

import { useEffect, useMemo, useState } from "react";
import { Camera, ChevronDown, Keyboard, Mic, Pencil, Plus, X } from "lucide-react";
import WaterCard from "@/components/dashboard/WaterCard";
import MealPhoto from "@/components/diet/MealPhoto";
import MacroPills from "@/components/diet/fuel/MacroPills";
import { fuelRows, logHeading, mealClock, mealSuggestions, plainMealName, type MealSuggestion } from "@/components/diet/fuel/fuelPlan";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import { shortDayLabel, slotForHour, type MealSlot } from "@/lib/nutrition/fuel-ui";
import type { MealEntry, UserProfileDocument } from "@/types";

const IDEAS_KEY = "satat:fuel-ideas-hidden";

interface Props {
  date: string;
  isToday: boolean;
  userId?: string;
  meals: MealEntry[];
  /** Meals from earlier days, for the suggestions; null while they load. */
  history: MealEntry[] | null;
  /** Loading or failed: shown in place of the meals. */
  status: React.ReactNode;
  /** Left of the user's own goals; null when they have not set any. */
  proteinLeft: number | null;
  caloriesLeft: number | null;
  /** Someone with a health condition gets ideas without a push towards a number. */
  gentle: boolean;
  baseline?: Pick<UserProfileDocument["baseline"], "dietaryPattern" | "foodAvoidances"> | null;
  expandedId: string | null;
  onToggle: (id: string) => void;
  onScan: (slot?: MealSlot) => void;
  onSay: () => void;
  onType: () => void;
  onIdea: (idea: MealSuggestion) => void;
  onEdit: (meal: MealEntry) => void;
  renderDetails: (meal: MealEntry) => React.ReactNode;
}

/** The phone's Fuel screen below the day's ring: log, ideas, the day's meals, water. */
export default function PhoneFuel(p: Props) {
  // The hour is read after mounting, so the server and the phone never disagree on it.
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => setHour(new Date().getHours()), [p.meals, p.date]);

  return (
    <div className="fu">
      <section aria-labelledby="fuel-log">
        <div className="fu-sec"><h2 id="fuel-log">{hour === null ? "Add a meal" : logHeading({ isToday: p.isToday, hour, meals: p.meals })}</h2></div>
        <button type="button" className="fu-scan-btn press" onClick={() => p.onScan()}><Camera aria-hidden="true" />Scan your plate</button>
        <div className="fu-two">
          <button type="button" className="fu-soft press" onClick={p.onSay}><Mic aria-hidden="true" />Say it</button>
          <button type="button" className="fu-soft press" onClick={p.onType}><Keyboard aria-hidden="true" />Type it</button>
        </div>
      </section>

      {p.isToday && !p.status && p.history && hour !== null && <Ideas {...p} history={p.history} hour={hour} />}

      <div className="fu-sec"><h2>{p.isToday ? "Today’s meals" : `Meals on ${shortDayLabel(p.date)}`}</h2></div>
      {p.status ?? (
        <ul className="fu-card fu-meals">
          {fuelRows(p.meals).map(({ slot, label, meal }) => meal
            ? <MealRow key={meal.id} meal={meal} label={label} {...p} />
            : (
              <li key={slot}>
                <button type="button" className="fu-row press-soft" onClick={() => p.onScan(slot)} aria-label={`${label}, not logged. Scan it`}>
                  <span className="fu-thumb"><Plus aria-hidden="true" /></span>
                  <span><b>{label}</b><small>Not logged yet</small></span>
                </button>
              </li>
            ))}
        </ul>
      )}

      <WaterCard date={p.date} isToday={p.isToday} userId={p.userId} look="glasses" />
    </div>
  );
}

function MealRow({ meal, label, date, expandedId, onToggle, onEdit, renderDetails }: { meal: MealEntry; label: string } & Pick<Props, "date" | "expandedId" | "onToggle" | "onEdit" | "renderDetails">) {
  const name = plainMealName(meal.name);
  const open = expandedId === meal.id;
  const time = mealClock(meal, date);
  return (
    <li>
      <div className="fu-meal">
        <button type="button" className="fu-row" aria-expanded={open} onClick={() => onToggle(meal.id)}>
          <MealPhoto name={meal.name} storedUrl={meal.photoUrl} className="fu-thumb" iconClassName="w-6 h-6" />
          <span><b data-open={open}>{name}</b><small>{label}{time && `, ${time}`}<ChevronDown aria-hidden="true" data-open={open} /></small></span>
        </button>
        <button type="button" className="fu-icon press" aria-label={`Edit ${name}`} onClick={() => onEdit(meal)}><Pencil aria-hidden="true" /></button>
      </div>
      <MacroPills macros={meal.macros} />
      {open && renderDetails(meal)}
    </li>
  );
}

/** Orbit's offer: meals they log often, then ideas close to them. Tapping one opens the form to check it first. */
function Ideas({ date, meals, history, hour, proteinLeft, caloriesLeft, gentle, baseline, onIdea }: Props & { history: MealEntry[]; hour: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try { setShow(localStorage.getItem(IDEAS_KEY) !== date); } catch { setShow(true); }
  }, [date]);
  const slot = slotForHour(hour);
  const suggestions = useMemo(() => mealSuggestions({
    history, today: meals, date, slot, diet: baseline?.dietaryPattern, avoid: baseline?.foodAvoidances,
    caloriesLeft: gentle ? null : caloriesLeft, proteinLeft: gentle ? null : proteinLeft,
  }), [history, meals, date, slot, baseline, gentle, caloriesLeft, proteinLeft]);
  if (!show) return null;
  const hide = () => {
    setShow(false);
    try { localStorage.setItem(IDEAS_KEY, date); } catch { /* storage unavailable */ }
  };
  const reached = !gentle && proteinLeft === 0 && meals.length > 0;
  const ideas = reached ? [] : suggestions;
  const own = ideas.some((idea) => idea.own);
  if (!reached && !ideas.length) return null;
  return (
    <section className="fu-offer" aria-label="From Orbit">
      <OrbitHalo size={62} mood={reached ? "happy" : "insight"} aria-hidden="true" />
      <p>
        {reached ? <><b>Protein goal reached.</b> Anything from here is a bonus.</>
          : !gentle && proteinLeft ? <><b>{proteinLeft} g of protein to go.</b> {own ? "Some of your own meals would help." : "Any of these would help."}</>
          : <><b>Not sure what to eat?</b> {own ? "Here are meals you’ve had before." : "Here are a few ideas."}</>}
      </p>
      <button type="button" className="fu-x" aria-label="Hide for today" onClick={hide}><X aria-hidden="true" /></button>
      {ideas.length > 0 && (
        <>
          <ul className="fu-ideas no-scrollbar">
            {ideas.map((idea) => (
              <li key={idea.name}>
                <button type="button" className="press press-soft" onClick={() => onIdea(idea)}>
                  <MealPhoto name={idea.photoName} storedUrl={idea.photo} className="fu-idea-photo" iconClassName="w-9 h-9" />
                  <span><span><b>{idea.name}</b><small>{idea.why}</small></span><MacroPills macros={idea.macros} /></span>
                </button>
              </li>
            ))}
          </ul>
          <small>Check the numbers before you log.</small>
        </>
      )}
    </section>
  );
}
