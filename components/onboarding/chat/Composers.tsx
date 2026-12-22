"use client";

import React, { useState } from "react";
import {
  ArrowRight, Star, Armchair, Check, Footprints, HardHat, Activity,
} from "lucide-react";
import { CONSENT_VERSION } from "@/lib/onboarding/constants";
import type { HealthCondition } from "@/lib/onboarding/validation";
import type { OnboardingFormValues } from "../types";
import { AGE_RANGE, HEIGHT_RANGE_CM, WEIGHT_RANGE_KG, heightRangeError, weightRangeError } from "../fieldRules";
import {
  SOURCE_CHOICES, ACTIVITY_CHOICES, AVOIDANCE_CHOICES, DAY_CHOICES, DIET_CHOICES, EQUIPMENT_CHOICES, EXPERIENCE_CHOICES,
  FOCUS_CHOICES, HEALTH_CHOICES, PACE_CHOICES, SEX_CHOICES, TIME_CHOICES, WINDOW_CHOICES,
} from "@/lib/onboarding/chatScript";

type Update = <K extends keyof OnboardingFormValues>(key: K, value: OnboardingFormValues[K]) => void;
type Answer = (overrides?: Partial<OnboardingFormValues>) => void;

interface BaseProps {
  values: OnboardingFormValues;
  update: Update;
  onAnswer: Answer;
  isSaving: boolean;
}
interface SkippableProps extends BaseProps { onSkip: () => void }

/* ---------- small building blocks ---------- */

function Primary({ children, disabled, onClick, label, describedBy }: {
  children: React.ReactNode; disabled?: boolean; onClick: () => void; label?: string; describedBy?: string;
}) {
  return (
    <button type="button" className="obc-primary press" disabled={disabled} aria-label={label} aria-describedby={describedBy} onClick={onClick}>
      {children}
    </button>
  );
}

function Skip({ onSkip, disabled }: { onSkip: () => void; disabled?: boolean }) {
  return <button type="button" className="obc-skip" onClick={onSkip} disabled={disabled}>Skip for now</button>;
}

function Chip({ pressed, onClick, children, disabled }: { pressed: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return <button type="button" className="obc-chip press" aria-pressed={pressed} onClick={onClick} disabled={disabled}>{children}</button>;
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="obc-group">
      <p className="obc-label">{label}</p>
      <div className="obc-chips">{children}</div>
    </div>
  );
}

type Option = { id: string; label: string; hint: string; icon?: React.ComponentType<{ className?: string }>; image?: string };

/** Tap a row and that is the answer: the chat moves straight on. */
function OptionList({ options, selected, onPick, disabled, label }: {
  options: Option[]; selected: string | null; onPick: (id: string) => void; disabled: boolean; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="obc-options">
      {options.map((o, i) => {
        const Icon = o.icon;
        return (
          <button key={o.id} type="button" className="obc-option press" aria-pressed={selected === o.id} disabled={disabled}
            style={{ ["--d" as string]: `${i * 45}ms` } as React.CSSProperties} onClick={() => onPick(o.id)}>
            {o.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.image} alt="" className="obc-option-photo" loading="lazy" decoding="async" />
            ) : Icon ? (
              <span className="obc-option-icon" aria-hidden="true"><Icon className="w-5 h-5" /></span>
            ) : null}
            <span className="min-w-0 flex-1 text-left">
              <span className="obc-option-title">{o.label}</span>
              <span className="obc-option-hint">{o.hint}</span>
            </span>
            {selected === o.id && <Check className="w-4 h-4 shrink-0 text-[var(--brand)]" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- step composers ---------- */

export function ConsentComposer({ values, update, onAnswer, isSaving }: BaseProps) {
  const [adult, setAdult] = useState(values.confirmedAge18Plus);
  const [agreed, setAgreed] = useState(typeof values.consentGivenAt === "number" && values.consentGivenAt > 0);
  const ready = adult && agreed;

  const toggleAdult = () => { setAdult(!adult); update("confirmedAge18Plus", !adult); };
  const toggleAgreed = () => {
    const next = !agreed;
    setAgreed(next);
    update("consentGivenAt", next ? Date.now() : null);
    update("consentVersion", next ? CONSENT_VERSION : null);
  };
  const begin = () => {
    if (!ready) return;
    const at = typeof values.consentGivenAt === "number" && values.consentGivenAt > 0 ? values.consentGivenAt : Date.now();
    onAnswer({ confirmedAge18Plus: true, consentGivenAt: at, consentVersion: CONSENT_VERSION });
  };

  return (
    <div className="obc-stack">
      <div className="obc-check-row" role="checkbox" aria-checked={adult} tabIndex={0} onClick={toggleAdult}
        onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggleAdult(); } }}>
        <span className="obc-box" aria-hidden="true">{adult && <Check className="w-3.5 h-3.5" />}</span>
        <span>I&apos;m 18 or older</span>
      </div>
      <div className="obc-check-row" role="checkbox" aria-checked={agreed} tabIndex={0} onClick={toggleAgreed}
        onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggleAgreed(); } }}>
        <span className="obc-box" aria-hidden="true">{agreed && <Check className="w-3.5 h-3.5" />}</span>
        <span>
          I agree to the <a href="/terms" target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()} className="obc-link">Terms</a> and{" "}
          <a href="/privacy" target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()} className="obc-link">Privacy Policy</a>, including AI
          processing of my meal photos, voice and Orbit messages.
        </span>
      </div>
      <Primary disabled={!ready || isSaving} onClick={begin}>Let&apos;s begin<ArrowRight className="w-4 h-4" /></Primary>
    </div>
  );
}

export function FocusComposer({ values, onAnswer, isSaving }: BaseProps) {
  return (
    <OptionList label="Your goal" disabled={isSaving} selected={values.focusGoal}
      options={[...FOCUS_CHOICES]}
      onPick={(id) => onAnswer({ focusGoal: id as OnboardingFormValues["focusGoal"] })} />
  );
}

export function RatingComposer({ values, onPick, onSkip, isSaving }: {
  values: OnboardingFormValues; onPick: (stars: number) => void; onSkip: () => void; isSaving: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? values.setupRating ?? 0;
  return (
    <div className="obc-stack">
      <div role="group" aria-label="How is setup going, from 1 to 5 stars" className="obc-stars" onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className="obc-star press" data-on={n <= shown} disabled={isSaving}
            aria-label={`${n} out of 5 stars`} aria-pressed={values.setupRating === n}
            onMouseEnter={() => setHover(n)} onFocus={() => setHover(n)} onBlur={() => setHover(null)} onClick={() => onPick(n)}>
            <Star aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="obc-actions obc-actions--end"><Skip onSkip={onSkip} disabled={isSaving} /></div>
    </div>
  );
}

export function SourceComposer({ values, onPick, onSkip, isSaving }: {
  values: OnboardingFormValues; onPick: (id: NonNullable<OnboardingFormValues["heardFrom"]>) => void; onSkip: () => void; isSaving: boolean;
}) {
  return (
    <div className="obc-stack">
      <div role="group" aria-label="Where you heard about SATAT" className="obc-chips">
        {SOURCE_CHOICES.map((c) => (
          <Chip key={c.id} pressed={values.heardFrom === c.id} disabled={isSaving} onClick={() => onPick(c.id)}>{c.label}</Chip>
        ))}
      </div>
      <div className="obc-actions obc-actions--end"><Skip onSkip={onSkip} disabled={isSaving} /></div>
    </div>
  );
}

const CM_PER_INCH = 2.54;
const LB_PER_KG = 2.20462;
const num = (s: string) => (s.trim() ? Number(s) : null);

export function PhysicalComposer({ values, update, onAnswer, onSkip, isSaving }: SkippableProps) {
  const [unit, setUnit] = useState<"metric" | "imperial">("metric");
  const [age, setAge] = useState(values.age ? String(values.age) : "");
  const [cm, setCm] = useState(values.heightCm ? String(Math.round(values.heightCm)) : "");
  const [kg, setKg] = useState(values.weightKg ? String(values.weightKg) : "");
  const totalIn = values.heightCm ? Math.round(values.heightCm / CM_PER_INCH) : null;
  const [ft, setFt] = useState(totalIn ? String(Math.floor(totalIn / 12)) : "");
  const [inch, setInch] = useState(totalIn ? String(totalIn % 12) : "");
  const [lb, setLb] = useState(values.weightKg ? String(Math.round(values.weightKg * LB_PER_KG)) : "");
  // Prefilled fields count as touched, so a stored bad value shows its error straight away.
  const [touched, setTouched] = useState({ age: Boolean(values.age), height: Boolean(values.heightCm), weight: Boolean(values.weightKg) });

  const heightCm = unit === "metric"
    ? num(cm)
    : ft.trim() || inch.trim() ? Math.round(((Number(ft) || 0) * 12 + (Number(inch) || 0)) * CM_PER_INCH) : null;
  const weightKg = unit === "metric" ? num(kg) : lb.trim() ? Math.round((Number(lb) / LB_PER_KG) * 10) / 10 : null;
  const ageNum = age.trim() ? parseInt(age, 10) : null;

  const heightError = heightRangeError(heightCm, unit);
  const weightError = weightRangeError(weightKg, unit);
  const ageError = age.trim() && (ageNum === null || Number.isNaN(ageNum) || ageNum < 1)
    ? "Enter a valid age."
    : ageNum !== null && ageNum > AGE_RANGE.max ? `Enter an age between ${AGE_RANGE.min} and ${AGE_RANGE.max}.` : null;
  const blocking = heightError || weightError || ageError;

  // Only in-range values are stored, so Skip can never send one the server rejects.
  const storeHeight = (h: number | null) => update("heightCm", h !== null && h >= HEIGHT_RANGE_CM.min && h <= HEIGHT_RANGE_CM.max ? h : null);
  const storeWeight = (w: number | null) => update("weightKg", w !== null && w >= WEIGHT_RANGE_KG.min && w <= WEIGHT_RANGE_KG.max ? w : null);

  const onAge = (s: string) => {
    setAge(s);
    const n = s.trim() ? parseInt(s, 10) : NaN;
    // Under-18 ages are kept so Continue can route to the under-18 page.
    update("age", Number.isNaN(n) || n < 1 || n > AGE_RANGE.max ? null : n);
  };

  const field = (id: string, label: string, value: string, onChange: (s: string) => void, err: string | null, show: boolean, onBlur: () => void, suffix: string) => (
    <label className="obc-field" htmlFor={id}>
      <span className="obc-label">{label}</span>
      <span className="obc-input-wrap" data-invalid={Boolean(err && show)}>
        <input id={id} inputMode="numeric" className="obc-input" value={value} placeholder="–" aria-invalid={Boolean(err && show)}
          aria-describedby={err && show ? `${id}-err` : undefined} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} onBlur={onBlur} />
        <span className="obc-suffix">{suffix}</span>
      </span>
    </label>
  );

  return (
    <div className="obc-stack">
      <Group label="Sex, for the energy maths">
        {SEX_CHOICES.map((c) => (
          <Chip key={c.id} pressed={values.biologicalSex === c.id} onClick={() => update("biologicalSex", c.id)}>{c.label}</Chip>
        ))}
      </Group>
      <div className="obc-units" role="group" aria-label="Units">
        {(["metric", "imperial"] as const).map((u) => (
          <button key={u} type="button" className="obc-unit" aria-pressed={unit === u} onClick={() => setUnit(u)}>{u === "metric" ? "cm · kg" : "ft · lb"}</button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {field("ob-age", "Age", age, onAge, ageError, touched.age, () => setTouched((t) => ({ ...t, age: true })), "yrs")}
        {unit === "metric"
          ? field("ob-height", "Height", cm, (s) => { setCm(s); storeHeight(num(s)); }, heightError, touched.height, () => setTouched((t) => ({ ...t, height: true })), "cm")
          : (
            <div className="obc-field">
              <span className="obc-label">Height</span>
              <span className="obc-input-wrap obc-input-pair" data-invalid={Boolean(heightError && touched.height)}>
                <input aria-label="Feet" inputMode="numeric" className="obc-input" value={ft} placeholder="5" aria-invalid={Boolean(heightError && touched.height)}
                  onChange={(e) => { const s = e.target.value.replace(/\D/g, ""); setFt(s); storeHeight(s || inch ? Math.round(((Number(s) || 0) * 12 + (Number(inch) || 0)) * CM_PER_INCH) : null); }}
                  onBlur={() => setTouched((t) => ({ ...t, height: true }))} />
                <span className="obc-suffix">ft</span>
                <input aria-label="Inches" inputMode="numeric" className="obc-input" value={inch} placeholder="7"
                  onChange={(e) => { const s = e.target.value.replace(/\D/g, ""); setInch(s); storeHeight(ft || s ? Math.round(((Number(ft) || 0) * 12 + (Number(s) || 0)) * CM_PER_INCH) : null); }}
                  onBlur={() => setTouched((t) => ({ ...t, height: true }))} />
                <span className="obc-suffix">in</span>
              </span>
            </div>
          )}
        {unit === "metric"
          ? field("ob-weight", "Weight", kg, (s) => { setKg(s); storeWeight(num(s)); }, weightError, touched.weight, () => setTouched((t) => ({ ...t, weight: true })), "kg")
          : field("ob-weight", "Weight", lb, (s) => { setLb(s); storeWeight(s.trim() ? Math.round((Number(s) / LB_PER_KG) * 10) / 10 : null); }, weightError, touched.weight, () => setTouched((t) => ({ ...t, weight: true })), "lb")}
      </div>
      {[ageError && touched.age ? ["ob-age-err", ageError] : null, heightError && touched.height ? ["ob-height-err", heightError] : null, weightError && touched.weight ? ["ob-weight-err", weightError] : null]
        .filter((x): x is string[] => Boolean(x))
        .map(([id, msg]) => <p key={id} id={id} role="alert" className="obc-error-text">{msg}</p>)}
      <div className="obc-actions">
        <Skip onSkip={onSkip} disabled={isSaving} />
        <Primary label="Continue" describedBy={blocking ? "physical-continue-reason" : undefined} disabled={isSaving || Boolean(blocking)} onClick={() => onAnswer()}>
          Continue<ArrowRight className="w-4 h-4" />
        </Primary>
      </div>
      {blocking && <p id="physical-continue-reason" className="obc-reason">Check the numbers above to continue.</p>}
    </div>
  );
}

export function PaceComposer({ values, update, onAnswer, onSkip, isSaving }: SkippableProps) {
  const [pace, setPace] = useState(values.paceTier ?? "steady");
  const [target, setTarget] = useState(values.targetWeightKg ? String(values.targetWeightKg) : "");
  const parsed = target.trim() ? Number(target) : null;
  const error = weightRangeError(parsed, "metric");
  const perWeek = PACE_CHOICES.find((p) => p.id === pace)?.kgPerWeek ?? 0.36;
  const weeks = values.weightKg && parsed && !error ? Math.max(4, Math.round(Math.abs(values.weightKg - parsed) / perWeek)) : null;

  const onTarget = (s: string) => {
    setTarget(s);
    const n = s.trim() ? Number(s) : NaN;
    update("targetWeightKg", !Number.isNaN(n) && n >= WEIGHT_RANGE_KG.min && n <= WEIGHT_RANGE_KG.max ? Math.round(n * 10) / 10 : null);
  };

  return (
    <div className="obc-stack">
      <label className="obc-field" htmlFor="ob-target">
        <span className="obc-label">Target weight (optional)</span>
        <span className="obc-input-wrap" data-invalid={Boolean(error)}>
          <input id="ob-target" inputMode="decimal" className="obc-input" value={target}
            placeholder={values.weightKg ? String(Math.round(values.weightKg)) : "70"} aria-invalid={Boolean(error)}
            aria-describedby={error ? "ob-target-err" : undefined} onChange={(e) => onTarget(e.target.value.replace(/[^\d.]/g, ""))} />
          <span className="obc-suffix">kg</span>
        </span>
      </label>
      {error && <p id="ob-target-err" role="alert" className="obc-error-text">{error}</p>}
      <Group label="Pace">
        {PACE_CHOICES.map((p) => (
          <Chip key={p.id} pressed={pace === p.id} onClick={() => { setPace(p.id); update("paceTier", p.id); }}>{p.label}</Chip>
        ))}
      </Group>
      <p className="obc-note">
        About {perWeek} kg a week{weeks ? `, so roughly ${weeks} weeks to ${parsed} kg.` : "."}
      </p>
      <div className="obc-actions">
        <Skip onSkip={onSkip} disabled={isSaving} />
        <Primary label="Continue" disabled={isSaving || Boolean(error)} onClick={() => onAnswer({ paceTier: pace })}>
          Continue<ArrowRight className="w-4 h-4" />
        </Primary>
      </div>
    </div>
  );
}

const ACTIVITY_ICONS = { sedentary: Armchair, lightly_active: Footprints, moderately_active: Activity, very_active: HardHat } as const;
export function ActivityComposer({ values, onAnswer, onSkip, isSaving }: SkippableProps) {
  return (
    <div className="obc-stack">
      <OptionList label="Daily activity" disabled={isSaving} selected={values.activityLevel}
        options={ACTIVITY_CHOICES.map((c) => ({ ...c, icon: ACTIVITY_ICONS[c.id] }))}
        onPick={(id) => onAnswer({ activityLevel: id as OnboardingFormValues["activityLevel"] })} />
      <div className="obc-actions obc-actions--end"><Skip onSkip={onSkip} disabled={isSaving} /></div>
    </div>
  );
}

export function RhythmComposer({ values, update, onAnswer, isSaving }: BaseProps) {
  const [yes, setYes] = useState(values.includeWorkouts === true);
  const [days, setDays] = useState(values.workoutDaysPerWeek ?? 3);
  const [time, setTime] = useState(values.availableTrainingTimeMinutes ?? "30-45");
  const [win, setWin] = useState(values.preferredTrainingWindow ?? "morning");
  const [exp, setExp] = useState(values.trainingExperience ?? "beginner");

  if (!yes) {
    return (
      <div className="obc-chips obc-chips--big">
        <Chip pressed={false} disabled={isSaving} onClick={() => { setYes(true); update("includeWorkouts", true); }}>Yes, plan workouts</Chip>
        <Chip pressed={values.includeWorkouts === false} disabled={isSaving} onClick={() => onAnswer({
          includeWorkouts: false, workoutDaysPerWeek: null, availableTrainingTimeMinutes: null,
          preferredTrainingWindow: null, trainingExperience: null, equipmentAccess: null,
        })}>Not now</Chip>
      </div>
    );
  }

  return (
    <div className="obc-stack">
      <Group label="Days a week">
        {DAY_CHOICES.map((d) => <Chip key={d} pressed={days === d} onClick={() => setDays(d)}>{d}</Chip>)}
      </Group>
      <Group label="Time per session">
        {TIME_CHOICES.map((t) => <Chip key={t.id} pressed={time === t.id} onClick={() => setTime(t.id)}>{t.label}</Chip>)}
      </Group>
      <Group label="Best time to train">
        {WINDOW_CHOICES.map((w) => <Chip key={w.id} pressed={win === w.id} onClick={() => setWin(w.id)}>{w.label}</Chip>)}
      </Group>
      <Group label="Experience">
        {EXPERIENCE_CHOICES.map((x) => <Chip key={x.id} pressed={exp === x.id} onClick={() => setExp(x.id)}>{x.label}</Chip>)}
      </Group>
      <div className="obc-actions">
        <button type="button" className="obc-skip" onClick={() => setYes(false)}>No workouts</button>
        <Primary label="Continue" disabled={isSaving} onClick={() => onAnswer({
          includeWorkouts: true, workoutDaysPerWeek: days, availableTrainingTimeMinutes: time,
          preferredTrainingWindow: win, trainingExperience: exp, equipmentAccess: values.equipmentAccess ?? "commercial_gym",
        })}>Continue<ArrowRight className="w-4 h-4" /></Primary>
      </div>
    </div>
  );
}

export function EquipmentComposer({ values, onAnswer, isSaving }: BaseProps) {
  return (
    <OptionList label="Where you train" disabled={isSaving} selected={values.equipmentAccess}
      options={[...EQUIPMENT_CHOICES]}
      onPick={(id) => onAnswer({ equipmentAccess: id as OnboardingFormValues["equipmentAccess"] })} />
  );
}

export function DietComposer({ values, update, onAnswer, onSkip, isSaving }: SkippableProps) {
  const pattern = values.dietaryPattern;
  const avoid = values.foodAvoidances ?? [];
  const toggle = (tag: string) => update("foodAvoidances", avoid.includes(tag) ? avoid.filter((t) => t !== tag) : [...avoid, tag]);
  return (
    <div className="obc-stack">
      <div role="group" aria-label="How you eat" className="obc-group">
        <p className="obc-label">How you eat</p>
        <div className="obc-photo-strip">
          {DIET_CHOICES.map((d, i) => (
            <button key={d.id} type="button" className="obc-photo-tile press" aria-pressed={pattern === d.id}
              style={{ ["--d" as string]: `${i * 45}ms` } as React.CSSProperties} onClick={() => update("dietaryPattern", d.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={d.image} alt="" loading="lazy" decoding="async" />
              <span className="obc-photo-label">{d.label}</span>
              {pattern === d.id && <span className="obc-photo-tick" aria-hidden="true"><Check className="w-3 h-3" /></span>}
            </button>
          ))}
        </div>
      </div>
      <Group label="Anything you avoid? (optional)">
        {AVOIDANCE_CHOICES.map((t) => <Chip key={t} pressed={avoid.includes(t)} onClick={() => toggle(t)}>{t}</Chip>)}
      </Group>
      <div className="obc-actions">
        <Skip onSkip={onSkip} disabled={isSaving} />
        <Primary label="Continue" describedBy={!pattern ? "diet-continue-reason" : undefined} disabled={isSaving || !pattern} onClick={() => onAnswer()}>
          Continue<ArrowRight className="w-4 h-4" />
        </Primary>
      </div>
      {!pattern && <p id="diet-continue-reason" className="obc-reason">Pick how you eat, or skip for now.</p>}
    </div>
  );
}

export function HealthComposer({ health, setHealth, onAnswer, isSaving }: {
  health: HealthCondition[]; setHealth: (c: HealthCondition[]) => void; onAnswer: Answer; isSaving: boolean;
}) {
  // Nothing is pre-ticked: the user must choose a condition or "None of these".
  const toggle = (id: HealthCondition) => {
    if (id === "none") return setHealth(["none"]);
    const rest = health.filter((c) => c !== "none");
    setHealth(rest.includes(id) ? rest.filter((c) => c !== id) : [...rest, id]);
  };
  const chosen = health.length > 0;
  return (
    <div className="obc-stack">
      <div className="obc-checks">
        {HEALTH_CHOICES.map((c) => {
          const on = health.includes(c.id);
          return (
            <div key={c.id} className="obc-check-row" role="checkbox" aria-checked={on} tabIndex={0} onClick={() => toggle(c.id)}
              onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(c.id); } }}>
              <span className="obc-box" aria-hidden="true">{on && <Check className="w-3.5 h-3.5" />}</span>
              <span>{c.label}</span>
            </div>
          );
        })}
      </div>
      <Primary label="Build my plan" describedBy={!chosen ? "health-continue-reason" : undefined} disabled={!chosen || isSaving} onClick={() => onAnswer()}>
        {isSaving ? "Building your plan…" : "Build my plan"}<ArrowRight className="w-4 h-4" />
      </Primary>
      {!chosen && <p id="health-continue-reason" className="obc-reason">Choose any that apply, or &ldquo;None of these&rdquo;.</p>}
    </div>
  );
}
