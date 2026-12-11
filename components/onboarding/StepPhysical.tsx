// components/onboarding/StepPhysical.tsx
"use client";

import React, { useState, useMemo } from "react";
import { Ruler, Scale, Calendar, Activity, ArrowRight, Leaf, Minus, Plus } from "lucide-react";
import type { BiologicalSex } from "@/lib/onboarding/validation";
import type { OnboardingFormValues } from "./types";
import {
  AGE_RANGE,
  HEIGHT_RANGE_CM,
  WEIGHT_RANGE_KG,
  heightRangeError,
  stepValue,
  weightRangeError,
} from "./fieldRules";

interface StepPhysicalProps {
  formValues: OnboardingFormValues;
  updateFormField: <K extends keyof OnboardingFormValues>(key: K, value: OnboardingFormValues[K]) => void;
  onNext: (overrides?: Partial<OnboardingFormValues>) => void;
  onBack: () => void;
  onSkip: () => void;
  isSaving: boolean;
}

type Field = "height" | "weight" | "age";

// Placeholders double as the starting point for the +/− steppers on an empty field.
const HEIGHT_PLACEHOLDER_CM = 175;
const AGE_PLACEHOLDER = 28;

const inputClass = (hasError: boolean, size = "text-3xl") =>
  `min-w-0 bg-white/70 border rounded-xl px-2 py-0.5 font-serif ${size} font-normal text-[#1C1917] placeholder:text-[#1C1917]/30 focus:outline-none focus:ring-2 focus:ring-[#2D6A4F]/40 focus:border-[#2D6A4F] ${
    hasError ? "border-red-500" : "border-[#1C1917]/20"
  }`;

const chipClass = (active: boolean) =>
  `min-h-11 rounded-full text-xs transition-all cursor-pointer ${
    active
      ? "bg-[#191D1A] text-white font-semibold shadow-xs"
      : "text-[#57534E] hover:text-[#1C1917] font-medium"
  }`;

function parseNum(val: string): number | null {
  if (!val.trim()) return null;
  const n = parseFloat(val);
  return Number.isNaN(n) ? null : n;
}

export function StepPhysical({
  formValues,
  updateFormField,
  onNext,
  isSaving,
}: StepPhysicalProps) {
  const [unitSystem, setUnitSystem] = useState<"metric" | "imperial">("metric");

  const [heightCmInput, setHeightCmInput] = useState<string>(
    formValues.heightCm ? String(formValues.heightCm) : ""
  );
  const [weightKgInput, setWeightKgInput] = useState<string>(
    formValues.weightKg ? String(formValues.weightKg) : ""
  );

  const initialFeet = formValues.heightCm
    ? Math.floor(formValues.heightCm / 2.54 / 12)
    : "";
  const initialInches = formValues.heightCm
    ? Math.round((formValues.heightCm / 2.54) % 12)
    : "";
  const [heightFeetInput, setHeightFeetInput] = useState<string>(
    initialFeet !== "" ? String(initialFeet) : ""
  );
  const [heightInchesInput, setHeightInchesInput] = useState<string>(
    initialInches !== "" ? String(initialInches) : ""
  );
  const [weightLbsInput, setWeightLbsInput] = useState<string>(
    formValues.weightKg ? String(Math.round(formValues.weightKg * 2.20462)) : ""
  );

  const [ageInput, setAgeInput] = useState<string>(
    formValues.age ? String(formValues.age) : ""
  );

  // Errors show once a field has been left (or was pre-filled), not while typing.
  const [touched, setTouched] = useState<Record<Field, boolean>>({
    height: Boolean(formValues.heightCm),
    weight: Boolean(formValues.weightKg),
    age: Boolean(formValues.age),
  });
  const touch = (field: Field) => setTouched((t) => (t[field] ? t : { ...t, [field]: true }));

  const sexSelected = formValues.biologicalSex;

  const heightCmParsed = parseNum(heightCmInput);
  const weightKgParsed = parseNum(weightKgInput);
  const ageParsed = ageInput.trim() ? parseInt(ageInput, 10) : null;

  const heightError = heightRangeError(heightCmParsed, unitSystem);
  const weightError = weightRangeError(weightKgParsed, unitSystem);
  const ageError =
    ageInput.trim() && (ageParsed === null || Number.isNaN(ageParsed) || ageParsed < 1)
      ? "Please enter a valid age."
      : ageParsed !== null && ageParsed > AGE_RANGE.max
        ? `Please enter an age between ${AGE_RANGE.min} and ${AGE_RANGE.max}.`
        : null;
  const blockingError = heightError || weightError || ageError;

  const liveBiometrics = useMemo(() => {
    const h = formValues.heightCm;
    const w = formValues.weightKg;
    const a = formValues.age;
    if (!h || !w || h < 120 || w < 35) return { bmi: null, bmr: null };
    const bmi = Math.round((w / Math.pow(h / 100, 2)) * 10) / 10;
    let bmr: number | null = null;
    if (a && a >= 18 && a <= 100) {
      const base = 10 * w + 6.25 * h - 5 * a;
      if (sexSelected === "male") bmr = Math.round(base + 5);
      else if (sexSelected === "female") bmr = Math.round(base - 161);

    }
    return { bmi, bmr };
  }, [formValues.heightCm, formValues.weightKg, formValues.age, sexSelected]);

  // Only in-range values are stored, so Skip can never send a value the server rejects.
  const storeHeight = (cm: number | null) => {
    updateFormField(
      "heightCm",
      cm !== null && cm >= HEIGHT_RANGE_CM.min && cm <= HEIGHT_RANGE_CM.max ? cm : null
    );
  };
  const storeWeight = (kg: number | null) => {
    updateFormField(
      "weightKg",
      kg !== null && kg >= WEIGHT_RANGE_KG.min && kg <= WEIGHT_RANGE_KG.max ? kg : null
    );
  };

  const handleHeightCmChange = (val: string) => {
    setHeightCmInput(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      storeHeight(Math.round(num * 10) / 10);
      const totalInches = num / 2.54;
      setHeightFeetInput(String(Math.floor(totalInches / 12)));
      setHeightInchesInput(String(Math.round(totalInches % 12)));
    } else {
      storeHeight(null);
    }
  };

  const handleImperialHeightChange = (feet: string, inches: string) => {
    setHeightFeetInput(feet);
    setHeightInchesInput(inches);
    const f = parseFloat(feet) || 0;
    const i = parseFloat(inches) || 0;
    if (f > 0 || i > 0) {
      const cm = Math.round((f * 12 + i) * 2.54 * 10) / 10;
      setHeightCmInput(String(cm));
      storeHeight(cm);
    } else {
      setHeightCmInput("");
      storeHeight(null);
    }
  };

  const handleWeightKgChange = (val: string) => {
    setWeightKgInput(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      storeWeight(Math.round(num * 10) / 10);
      setWeightLbsInput(String(Math.round(num * 2.20462)));
    } else {
      storeWeight(null);
    }
  };

  const handleWeightLbsChange = (val: string) => {
    setWeightLbsInput(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      const kg = Math.round((num / 2.20462) * 10) / 10;
      setWeightKgInput(String(kg));
      storeWeight(kg);
    } else {
      setWeightKgInput("");
      storeWeight(null);
    }
  };

  const handleAgeChange = (val: string) => {
    setAgeInput(val);
    const num = val.trim() ? parseInt(val, 10) : NaN;
    // Ages under 18 are kept so Continue can route to the under-18 page.
    if (isNaN(num) || num < 1 || num > AGE_RANGE.max) {
      updateFormField("age", null);
      return;
    }
    updateFormField("age", num);
  };

  // On an empty field the first tap fills in the placeholder value (no invented ±1).
  const stepHeight = (direction: 1 | -1) => {
    touch("height");
    const delta = unitSystem === "imperial" ? 2.54 * direction : direction;
    const next = stepValue(heightCmParsed, HEIGHT_PLACEHOLDER_CM, delta, HEIGHT_RANGE_CM.min, HEIGHT_RANGE_CM.max);
    handleHeightCmChange(String(Math.round(next * 10) / 10));
  };

  const stepAge = (direction: 1 | -1) => {
    touch("age");
    const current = ageParsed !== null && !Number.isNaN(ageParsed) ? ageParsed : null;
    handleAgeChange(String(stepValue(current, AGE_PLACEHOLDER, direction, AGE_RANGE.min, AGE_RANGE.max)));
  };

  const handleSelectSex = (sex: BiologicalSex) => {
    updateFormField("biologicalSex", sex);
  };

  const handleContinue = () => {
    if (blockingError) {
      setTouched({ height: true, weight: true, age: true });
      return;
    }
    // The wizard sends ages under 18 to the under-18 page.
    onNext(ageParsed !== null ? { age: ageParsed } : undefined);
  };

  const sexDisplay =
    sexSelected === "male"
      ? "Male"
      : sexSelected === "female"
      ? "Female"
      : sexSelected === "prefer_not_to_say"
      ? "Prefer not to say"
      : "Not set";

  const showHeightError = touched.height && heightError;
  const showWeightError = touched.weight && weightError;
  const showAgeError = touched.age && ageError;

  return (
    <div className="flex flex-col justify-between flex-1 py-1 animate-fade-in">
      <div>
        {/* Eyebrow */}
        <div className="flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase text-[#2D6A4F]">
          <span className="w-2 h-2 rounded-full bg-[#2D6A4F]" />
          <span>ABOUT YOU</span>
        </div>

        {/* Headline */}
        <h1 className="font-serif font-normal text-[2.15rem] leading-[1.12] tracking-tight text-[#1C1917] mt-2">
          Where is your body <span className="italic text-[#B8432F]">starting from</span> today?
        </h1>
        <p className="text-xs sm:text-sm text-[#57534E] mt-2 leading-relaxed">
          Add the measurements you know. You can update them later.
        </p>

        {/* Unit Switcher Pill (Centered) */}
        <div className="flex justify-center mt-4">
          <div className="bg-[#EFECE4] p-1 rounded-full inline-flex" role="group" aria-label="Units">
            <button
              type="button"
              onClick={() => setUnitSystem("metric")}
              aria-pressed={unitSystem === "metric"}
              className={`px-5 ${chipClass(unitSystem === "metric")}`}
            >
              Metric (cm, kg)
            </button>
            <button
              type="button"
              onClick={() => setUnitSystem("imperial")}
              aria-pressed={unitSystem === "imperial"}
              className={`px-5 ${chipClass(unitSystem === "imperial")}`}
            >
              Imperial (ft/in, lbs)
            </button>
          </div>
        </div>

        {/* 2×2 Tactile Biometric Bento Grid */}
        <div className="grid grid-cols-2 gap-3.5 mt-4">
          {/* Card 1: Height */}
          <div className="bg-[#FCFBF9] rounded-[24px] p-4 shadow-xs border border-[#1C1917]/[0.05] flex flex-col justify-between min-h-[148px] min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider uppercase text-[#57534E]">
                HEIGHT
              </span>
              <Ruler className="w-4 h-4 text-[#6B645A]" />
            </div>

            <div className="my-2">
              {unitSystem === "metric" ? (
                <div className="flex items-baseline gap-1 min-w-0">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={heightCmInput}
                    onChange={(e) => handleHeightCmChange(e.target.value)}
                    onBlur={() => touch("height")}
                    placeholder={String(HEIGHT_PLACEHOLDER_CM)}
                    className={`flex-1 max-w-[6rem] ${inputClass(Boolean(showHeightError))}`}
                    aria-label="Height in centimeters"
                    aria-invalid={showHeightError ? true : undefined}
                    aria-describedby={showHeightError ? "height-error" : undefined}
                  />
                  <span className="font-serif text-lg italic text-[#6B645A] shrink-0">cm</span>
                </div>
              ) : (
                // Fits a 360px screen: inputs shrink to share the card width.
                <div className="flex items-baseline gap-1 min-w-0">
                  <input
                    type="number"
                    inputMode="numeric"
                    value={heightFeetInput}
                    onChange={(e) => handleImperialHeightChange(e.target.value, heightInchesInput)}
                    onBlur={() => touch("height")}
                    placeholder="5"
                    className={`flex-1 w-0 ${inputClass(Boolean(showHeightError), "text-2xl")}`}
                    aria-label="Height in feet"
                    aria-invalid={showHeightError ? true : undefined}
                    aria-describedby={showHeightError ? "height-error" : undefined}
                  />
                  <span className="font-serif text-sm italic text-[#6B645A] shrink-0">ft</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={heightInchesInput}
                    onChange={(e) => handleImperialHeightChange(heightFeetInput, e.target.value)}
                    onBlur={() => touch("height")}
                    placeholder="9"
                    className={`flex-1 w-0 ${inputClass(Boolean(showHeightError), "text-2xl")}`}
                    aria-label="Height in inches"
                    aria-invalid={showHeightError ? true : undefined}
                    aria-describedby={showHeightError ? "height-error" : undefined}
                  />
                  <span className="font-serif text-sm italic text-[#6B645A] shrink-0">in</span>
                </div>
              )}
              {showHeightError && (
                <span id="height-error" role="alert" className="text-xs text-red-600 block mt-1 leading-tight">
                  {heightError}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stepHeight(-1)}
                aria-label="Decrease height"
                className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] font-bold flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => stepHeight(1)}
                aria-label="Increase height"
                className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] font-bold flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Card 2: Weight */}
          <div className="bg-[#FCFBF9] rounded-[24px] p-4 shadow-xs border border-[#1C1917]/[0.05] flex flex-col justify-between min-h-[148px] min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider uppercase text-[#57534E]">
                WEIGHT
              </span>
              <Scale className="w-4 h-4 text-[#6B645A]" />
            </div>

            <div className="my-2">
              {unitSystem === "metric" ? (
                <div className="flex items-baseline gap-1 min-w-0">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={weightKgInput}
                    onChange={(e) => handleWeightKgChange(e.target.value)}
                    onBlur={() => touch("weight")}
                    placeholder="70"
                    className={`flex-1 max-w-[6rem] ${inputClass(Boolean(showWeightError))}`}
                    aria-label="Weight in kilograms"
                    aria-invalid={showWeightError ? true : undefined}
                    aria-describedby={showWeightError ? "weight-error" : undefined}
                  />
                  <span className="font-serif text-lg italic text-[#6B645A] shrink-0">kg</span>
                </div>
              ) : (
                <div className="flex items-baseline gap-1 min-w-0">
                  <input
                    type="number"
                    inputMode="decimal"
                    value={weightLbsInput}
                    onChange={(e) => handleWeightLbsChange(e.target.value)}
                    onBlur={() => touch("weight")}
                    placeholder="154"
                    className={`flex-1 max-w-[6rem] ${inputClass(Boolean(showWeightError))}`}
                    aria-label="Weight in pounds"
                    aria-invalid={showWeightError ? true : undefined}
                    aria-describedby={showWeightError ? "weight-error" : undefined}
                  />
                  <span className="font-serif text-lg italic text-[#6B645A] shrink-0">lbs</span>
                </div>
              )}
              {showWeightError && (
                <span id="weight-error" role="alert" className="text-xs text-red-600 block mt-1 leading-tight">
                  {weightError}
                </span>
              )}
            </div>

            <div className="bg-[#B7F0D0] text-[#1B4332] text-xs font-semibold px-3 py-1 rounded-full w-fit flex items-center gap-1.5 shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332]" />
              <span>Optional</span>
            </div>
          </div>

          {/* Card 3: Age */}
          <div className="bg-[#FCFBF9] rounded-[24px] p-4 shadow-xs border border-[#1C1917]/[0.05] flex flex-col justify-between min-h-[148px] min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider uppercase text-[#57534E]">
                AGE
              </span>
              <Calendar className="w-4 h-4 text-[#6B645A]" />
            </div>

            <div className="my-2">
              <div className="flex items-baseline gap-1 min-w-0">
                <input
                  type="number"
                  inputMode="numeric"
                  value={ageInput}
                  onChange={(e) => handleAgeChange(e.target.value)}
                  onBlur={() => touch("age")}
                  placeholder={String(AGE_PLACEHOLDER)}
                  className={`flex-1 max-w-[5rem] ${inputClass(Boolean(showAgeError))}`}
                  aria-label="Age in years"
                  aria-invalid={showAgeError ? true : undefined}
                  aria-describedby={showAgeError ? "age-error" : undefined}
                />
                <span className="font-serif text-lg italic text-[#6B645A] shrink-0">yrs</span>
              </div>
              {showAgeError && (
                <span id="age-error" role="alert" className="text-xs text-red-600 block mt-1 leading-tight">
                  {ageError}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stepAge(-1)}
                aria-label="Decrease age"
                className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] font-bold flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => stepAge(1)}
                aria-label="Increase age"
                className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] font-bold flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Card 4: Sex */}
          <div className="bg-[#FCFBF9] rounded-[24px] p-4 shadow-xs border border-[#1C1917]/[0.05] flex flex-col justify-between min-h-[148px] min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider uppercase text-[#57534E]">
                SEX
              </span>
              <Activity className="w-4 h-4 text-[#6B645A]" />
            </div>

            <div className="my-1">
              <div className="font-serif text-xl text-[#1C1917] leading-tight">
                {sexDisplay}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Sex">
              {(
                [
                  ["female", "Female"],
                  ["male", "Male"],
                  ["prefer_not_to_say", "Prefer not to say"],
                ] as [BiologicalSex, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectSex(id)}
                  aria-pressed={sexSelected === id}
                  className={`min-h-11 px-2 rounded-full text-xs font-medium leading-tight transition-all cursor-pointer ${
                    id === "prefer_not_to_say" ? "col-span-2" : ""
                  } ${
                    sexSelected === id
                      ? "bg-[#191D1A] text-white"
                      : "bg-[#EFECE4] text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Mint Mifflin-St Jeor Callout Card */}
        <div className="bg-[#B7F0D0]/80 border border-[#2D6A4F]/15 rounded-[24px] p-4 flex items-start gap-3.5 mt-4">
          <div className="w-9 h-9 rounded-full bg-[#1B4332] text-white flex items-center justify-center shrink-0">
            <Leaf className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-sans font-bold text-xs text-[#1B4332]">
              {liveBiometrics.bmr !== null ? `Estimated resting energy: ~${liveBiometrics.bmr.toLocaleString()} kcal / day` : "Add measurements, age and sex to estimate resting energy."}
            </h4>
            <p className="text-xs text-[#2D6A4F] mt-0.5 leading-relaxed">
              Estimated from your measurements using Mifflin-St Jeor.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Floating Capsule Bar */}
      <div className="bg-[#FCFBF9] rounded-full p-2.5 pl-5 shadow-[0_14px_34px_rgba(28,25,23,0.08)] border border-[#1C1917]/[0.05] flex items-center justify-between mt-5">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#C94A38] shrink-0" />
          <div>
            <span className="text-xs font-mono font-bold tracking-wider uppercase text-[#6B645A] block">
              ESTIMATED RESTING ENERGY
            </span>
            <span className="text-xs font-bold text-[#1C1917]">
              {liveBiometrics.bmr !== null ? `${liveBiometrics.bmr.toLocaleString()} kcal` : "Add your details"}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleContinue}
          disabled={isSaving || Boolean(blockingError)}
          aria-label="Continue"
          aria-describedby={blockingError ? "physical-continue-reason" : undefined}
          className="w-12 h-12 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white flex items-center justify-center disabled:opacity-40 shadow-sm transition-all active:scale-95 cursor-pointer shrink-0"
        >
          <ArrowRight className="w-5 h-5" />
          <span className="sr-only">Continue</span>
        </button>
      </div>
      {blockingError && (
        <p id="physical-continue-reason" className="text-xs text-[#6B645A] text-center mt-2">
          {blockingError}
        </p>
      )}
    </div>
  );
}
