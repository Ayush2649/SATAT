"use client";

import { notifyAiLimit } from "@/lib/ai/limitPrompt";
import ScanComponentEditor from "@/components/diet/ScanComponentEditor";
import { asksForGhee, checkBannerText, componentsForSave, componentsFromScan, dishesToCheck, extraGheeGrams, logButtonText, restoreScanDraft, setExtraGhee, summarizeComponents, type ScanComponent, type ScanSuggestion } from "@/lib/nutrition/scan-review";
import { includesIngredient } from "@/lib/nutrition/hints";
import Sheet from "@/components/ui/Sheet";
import React, { useState, useRef, useEffect } from "react";
import NextImage from "next/image";
import { AlertTriangle, Camera, Images, X } from "lucide-react";
import { cn, todayString } from "@/lib/utils";
import { mealTimestampFor, shortDayLabel, slotForHour, type MealSlot } from "@/lib/nutrition/fuel-ui";
import PlateRing from "@/components/diet/fuel/PlateRing";
import ScanReveal from "@/components/diet/fuel/ScanReveal";
import { revealSteps, type RevealStep } from "@/components/diet/fuel/fuelPlan";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import type { MealEntry } from "@/types";

export type MealScannerModalProps = {
  userId: string;
  date: string;
  initialMode?: "plate" | "barcode";
  /** The meal picked on the page; without one the clock decides. */
  slot?: MealSlot | null;
  onSave: (m: Omit<MealEntry, "id">) => unknown | Promise<unknown>;
  onClose: () => void;
  onSwitchToManual?: (draft?: { name: string; macros: MealEntry["macros"]; incomplete?: boolean }) => void;
  onSwitchToVoice?: () => void;
};

export interface QuickModifierPreset {
  label: string;
  componentChip: string;
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  isHomeCookedModifier?: boolean;
}

export const QUICK_MODIFIERS: QuickModifierPreset[] = [
  {
    label: "+ 1 Scoop Whey",
    componentChip: "Whey protein ~30 g",
    calories: 120,
    proteinG: 24,
    carbsG: 3,
    fatG: 1.5,
  },
  {
    label: "+ 1 tsp Ghee",
    componentChip: "Ghee ~5 g",
    calories: 45,
    proteinG: 0,
    carbsG: 0,
    fatG: 5,
  },
  {
    label: "+ Boiled Egg",
    componentChip: "Boiled egg ~50 g",
    calories: 78,
    proteinG: 6,
    carbsG: 1,
    fatG: 5,
  },
  {
    label: "Home Cooked",
    componentChip: "Home-cooked (low oil)",
    isHomeCookedModifier: true,
  },
];

export interface LiveScanMacroOptions {
  baseCalories: number;
  baseProtein: number;
  baseCarbs: number;
  baseFat: number;
  portionMultiplier?: number;
  activeModifiers: string[];
  serverVisibleItems?: string[];
  hintText?: string;
}

export interface LiveScanMacroResult {
  currentCalories: number;
  currentProtein: number;
  currentCarbs: number;
  currentFat: number;
  addonCalories: number;
  addonProtein: number;
  addonCarbs: number;
  addonFat: number;
  fatReduction: number;
}

export function calculateLiveScanMacros({
  baseCalories,
  baseProtein,
  baseCarbs,
  baseFat,
  portionMultiplier = 1.0,
  activeModifiers = [],
  serverVisibleItems = [],
  hintText = "",
}: LiveScanMacroOptions): LiveScanMacroResult {
  let scaledCalories = Math.round(baseCalories * portionMultiplier);
  let scaledCarbs = Math.round(baseCarbs * portionMultiplier);
  let scaledFat = Math.round(baseFat * portionMultiplier);
  let scaledProtein = Math.round(baseProtein * portionMultiplier);

  // Preparation labels do not establish an oil quantity.
  const fatReduction = 0;

  let addonCalories = 0;
  let addonProtein = 0;
  let addonCarbs = 0;
  let addonFat = 0;

  for (const mod of QUICK_MODIFIERS) {
    if (mod.isHomeCookedModifier) continue;
    const isActive = activeModifiers.includes(mod.label);
    let serverHasMod = false;

    if (mod.label === "+ 1 Scoop Whey") {
      serverHasMod = serverVisibleItems.some((v) => /whey|protein powder/i.test(v));
    } else if (mod.label === "+ 1 tsp Ghee") {
      serverHasMod = serverVisibleItems.some((v) => /\bghee\b/i.test(v));
    } else if (mod.label === "+ Boiled Egg") {
      serverHasMod = serverVisibleItems.some((v) => /\b(boiled\s+egg|egg)\b/i.test(v));
    }

    if (isActive && !serverHasMod) {
      addonCalories += mod.calories || 0;
      addonProtein += mod.proteinG || 0;
      addonCarbs += mod.carbsG || 0;
      addonFat += mod.fatG || 0;
    }
  }

  const lowerHint = hintText.toLowerCase();
  if (
    lowerHint &&
    !activeModifiers.includes("+ 1 Scoop Whey") &&
    !serverVisibleItems.some((v) => /whey/i.test(v)) &&
    includesIngredient(lowerHint, "whey")
  ) {
    addonCalories += 120;
    addonProtein += 24;
    addonCarbs += 3;
    addonFat += 1.5;
  }
  if (
    lowerHint &&
    !activeModifiers.includes("+ 1 tsp Ghee") &&
    !serverVisibleItems.some((v) => /\bghee\b/i.test(v)) &&
    includesIngredient(lowerHint, "ghee")
  ) {
    addonCalories += 45;
    addonFat += 5;
  }
  if (
    lowerHint &&
    !activeModifiers.includes("+ Boiled Egg") &&
    !serverVisibleItems.some((v) => /\begg\b/i.test(v)) &&
    includesIngredient(lowerHint, "(?:boiled\\s+)?egg")
  ) {
    addonCalories += 78;
    addonProtein += 6;
    addonCarbs += 1;
    addonFat += 5;
  }
  if (
    lowerHint &&
    !serverVisibleItems.some((v) => /curd|dahi/i.test(v)) &&
    includesIngredient(lowerHint, "curd|dahi")
  ) {
    addonCalories += 60;
    addonProtein += 3.5;
    addonCarbs += 4.7;
    addonFat += 3.3;
  }

  return {
    currentCalories: Math.max(0, Math.round(scaledCalories + addonCalories)),
    currentProtein: Math.max(0, Math.round(scaledProtein + addonProtein)),
    currentCarbs: Math.max(0, Math.round(scaledCarbs + addonCarbs)),
    currentFat: Math.max(0, Math.round(scaledFat + addonFat)),
    addonCalories,
    addonProtein,
    addonCarbs,
    addonFat,
    fatReduction,
  };
}

// Preserve scan detail; a separate small thumbnail is produced when logging.
async function resizeImageClient(
  file: File,
  maxDim = 1536,
  quality = 0.85 // about a third smaller to upload than 0.92, which matters on weak mobile data
): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      const img = new Image();
      img.onerror = () => {
        const raw = dataUrl.split(",")[1];
        resolve({ base64: raw, mimeType: file.type || "image/jpeg" });
      };
      img.onload = () => {
        try {
          let width = img.width;
          let height = img.height;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            const raw = dataUrl.split(",")[1];
            return resolve({ base64: raw, mimeType: file.type || "image/jpeg" });
          }

          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const scaledDataUrl = canvas.toDataURL("image/jpeg", quality);
          const base64 = scaledDataUrl.split(",")[1];
          resolve({ base64, mimeType: "image/jpeg" });
        } catch {
          const raw = dataUrl.split(",")[1];
          resolve({ base64: raw, mimeType: file.type || "image/jpeg" });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export default function MealScannerModal({
  userId,
  date,
  initialMode = "plate",
  slot,
  onSave,
  onClose,
  onSwitchToManual,
  onSwitchToVoice,
}: MealScannerModalProps) {
  // Two pickers: the camera one opens the camera on phones; the gallery one never forces it.
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [hour] = useState(() => new Date().getHours());
  const logLabel = date !== todayString() ? `Log to ${shortDayLabel(date)}` : slot || hour >= 5 ? `Log ${slot ?? slotForHour(hour)}` : "Log meal";
  const abortControllerRef = useRef<AbortController | null>(null);

  // Plate Photo AI state (starts strictly empty - zero fake preloaded photos!)
  const [preview, setPreview] = useState<string>("");
  const [scanning, setScanning] = useState(false);
  const [scanStage, setScanStage] = useState("Getting your photo ready");
  const [result, setResult] = useState<any>(null);
  const [components, setComponents] = useState<ScanComponent[]>([]);
  const [suggestions, setSuggestions] = useState<ScanSuggestion[]>([]);
  const [saving, setSaving] = useState(false);
  const [draftReady, setDraftReady] = useState("");
  const draftKey = `satat_scan_review_${encodeURIComponent(userId)}_${date}`;
  useEffect(() => {
    setDraftReady("");
    setComponents([]); setSuggestions([]); setResult(null);
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || "null");
      if ([1, 2].includes(draft?.version) && Array.isArray(draft.rows) && (draft.rows.length || draft.suggestions?.length) && Date.now() - draft.savedAt < 86400000 && draft.rows.every((row: any) => typeof row.id === "string" && typeof row.name === "string" && typeof row.amount === "string" && typeof row.unit === "string" && row.micros)) {
        setComponents(restoreScanDraft(draft.rows, draft.version));
        setSuggestions(Array.isArray(draft.suggestions) ? draft.suggestions.filter((item: any) => typeof item.id === "string" && typeof item.name === "string" && typeof item.label === "string" && typeof item.quantity === "number" && Number.isFinite(item.quantity) && item.quantity > 0 && typeof item.unit === "string") : []); setResult({ name: "Saved meal review", foods: [], confidence: "low", ambiguity: "high" });
      }
    } catch { /* Invalid or unavailable local drafts are ignored. */ }
    setDraftReady(draftKey);
  }, [draftKey]);
  useEffect(() => {
    if (draftReady !== draftKey) return;
    if (!components.length && !suggestions.length) { try { localStorage.removeItem(draftKey); } catch {} return; }
    try { localStorage.setItem(draftKey, JSON.stringify({ version: 2, savedAt: Date.now(), rows: components, suggestions })); } catch { /* Review still works without local storage. */ }
  }, [components, suggestions, draftKey, draftReady]);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");
  const [isPhotoUnavailable, setIsPhotoUnavailable] = useState(false);
  const [mounted, setMounted] = useState(false);
  const lastUploadedFileRef = useRef<File | null>(null);

  useEffect(() => {
    setMounted(true);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const handleClose = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    onClose();
  };

  const resetPlateState = () => {
    setPreview("");
    setResult(null);
    setComponents([]); setSuggestions([]);
    try { localStorage.removeItem(draftKey); } catch { /* Storage restricted. */ }
    setError("");
    setIsPhotoUnavailable(false);
  };

  const handleFile = async (file: File, hintOverride?: string) => {
    if (file === lastUploadedFileRef.current && components.some(row => row.portionSource === "user")) {
      setError("Your component corrections are kept. Choose another photo to start a new scan."); return;
    }
    lastUploadedFileRef.current = file;
    if (scanning) return;
    setError("");
    setIsPhotoUnavailable(false);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setResult(null);
    setSaidNoGhee(false);
    setReveal(null);
    setScanning(true);
    setScanStage("Getting your photo ready");

    const timeout = setTimeout(() => controller.abort(), 45000);
    let stageTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) throw new Error("Choose an image under 15 MB.");
      const { base64, mimeType } = await resizeImageClient(file);
      setPreview(`data:${mimeType};base64,${base64}`);

      setScanStage("Finding each dish");
      stageTimer = setTimeout(() => {
        if (!controller.signal.aborted) {
          setScanStage("Adding up calories and macros");
        }
      }, 2200);

      const res = await fetch("/api/analyze-meal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          hint: (hintOverride ?? hint).trim() || undefined,
        }),
      });
      notifyAiLimit(res);

      clearTimeout(stageTimer);

      if (controller.signal.aborted) return;

      const data = await res.json();
      if (data.error) {
        if (data.error === "PHOTO_UNAVAILABLE" || data.message?.includes("Photo scan is busy")) {
          setIsPhotoUnavailable(true);
          setError("Photo scan is busy. Type or speak your meal instead.");
        } else {
          setError(data.error);
        }
      } else {
        const found = componentsFromScan(data.foods || []);
        const steps = data.noFoodDetected ? [] : revealSteps(found);
        setReveal(steps.length ? steps : null);
        setResult(data);
        setComponents(found);
        setSuggestions(data.reviewSuggestions || []);

        // Add-ons are explicit user edits, never inferred selections.
          }
    } catch (err: any) {
      if (err?.name === "AbortError") { setError("The scan took too long. Try again, or enter your meal manually."); return; }
      setError(err?.message === "Choose an image under 15 MB." ? err.message : "Failed to analyze image. Please try again.");
    } finally {
      clearTimeout(timeout);
      clearTimeout(stageTimer);
      setScanning(false);
    }
  };

  const handleReanalyzeWithHint = () => {
    if (lastUploadedFileRef.current) {
      handleFile(lastUploadedFileRef.current);
    }
  };

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so picking the same photo again still fires a change.
    e.target.value = "";
    if (file) void handleFile(file);
  };
  const canRetryScan = Boolean(lastUploadedFileRef.current) && error !== "Choose an image under 15 MB." && !error.startsWith("Your component corrections");

  const isNoFoodDetected = Boolean(result?.noFoodDetected);
  const [editingFood, setEditingFood] = useState(false);
  const [saidNoGhee, setSaidNoGhee] = useState(false);
  // The dishes being poured into the ring right after a scan; null once the list is open.
  const [reveal, setReveal] = useState<RevealStep[] | null>(null);

  const componentSummary = summarizeComponents(components);
  const { calories: currentCalories, proteinG: currentProtein, carbsG: currentCarbs, fatG: currentFat } = componentSummary.totals;
  const needsInventoryReview = suggestions.length > 0 || components.some(row => !!row.reviewNote);
  const toCheck = dishesToCheck(components);
  const checkBanner = checkBannerText(toCheck);
  const reviewRef = useRef<HTMLDivElement>(null);
  /** Takes the user straight to the next thing that blocks logging, instead of a greyed-out button. */
  const goToNextCheck = () => {
    const root = reviewRef.current;
    const target = root?.querySelector<HTMLButtonElement>('[data-needs-check="true"]') ?? root?.querySelector<HTMLButtonElement>('[aria-label="Possible missing dishes"] button');
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    if (target.dataset.needsCheck) target.click(); else target.focus();
  };
  const blockedOnReview = !editingFood && !saving && (toCheck.length > 0 || suggestions.length > 0);
  const componentNames = Array.from(new Set(components.map(row => row.name.trim()).filter(Boolean)));
  const scanTitle = components.some(row => row.portionSource === "user") || !result?.name || result.name === "Saved meal review" ? "Your plate" : componentNames.length === 1 ? componentNames[0] : result.name;
  const detectedDishName = components.map(row => row.name.trim()).filter(Boolean).join(" + ") || "Meal estimate";
  const handleLogPlateMeal = async () => {
    if (saving) return;
    if (!componentSummary.complete || needsInventoryReview || editingFood || currentCalories <= 0) {
      setError("Finish editing your meal before logging."); return;
    }
    setSaving(true);
    try {
      const thumbnail = lastUploadedFileRef.current ? await resizeImageClient(lastUploadedFileRef.current, 500, 0.78) : null;
      const saved = await onSave({ userId, date, name: detectedDishName, macros: { calories: currentCalories, proteinG: currentProtein, carbsG: currentCarbs, fatG: currentFat }, ...(thumbnail && thumbnail.base64.length < 150000 ? { photoUrl: `data:${thumbnail.mimeType};base64,${thumbnail.base64}` } : {}), createdAt: mealTimestampFor(date), nutritionStatus: "estimated", hasIncompleteNutrition: false, scanReview: JSON.parse(JSON.stringify({ version: 1, components: componentsForSave(components), micronutrients: componentSummary.micronutrients })) });
      if (saved !== false) { try { localStorage.removeItem(draftKey); } catch { /* Storage restricted. */ } }
    } catch { setError("Could not save. Your reviewed components are kept; try again."); }
    finally { setSaving(false); }
  };

  if (!mounted || typeof document === "undefined") {
    return null;
  }

  const revealing = Boolean(reveal && result) && !scanning;
  const reviewing = Boolean(result) && !scanning && !isNoFoodDetected && !revealing;
  const ghee = extraGheeGrams(components);
  const pickGhee = (grams: number) => { setSaidNoGhee(grams === 0); setComponents(rows => setExtraGhee(rows, grams)); setError(""); };
  const noteBox = (
    <div className="fu-note">
      <label htmlFor="scan-note">Anything a photo can’t show? <span>Optional</span></label>
      <div>
        <input
          id="scan-note" type="text" enterKeyHint="done" placeholder="2 aloo parathas, extra ghee" value={hint}
          onChange={(e) => setHint(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && result && !scanning && hint.trim()) {
              e.preventDefault();
              handleReanalyzeWithHint();
            }
          }}
        />
        {result && !scanning && hint.trim() && <button type="button" className="press" onClick={handleReanalyzeWithHint}>Scan again with this</button>}
      </div>
    </div>
  );

  return (
    <Sheet
      title="Scan your plate"
      onClose={handleClose}
      closeOnBackdrop={!scanning && !saving}
      size="lg"
      closeLabel="Close Scanner"
      hideHeader={Boolean(preview)}
      className="fu"
      bodyClassName="fu-scan px-0 py-0"
      footer={reviewing ? (
        blockedOnReview
          ? <button type="button" onClick={goToNextCheck} className="fu-scan-btn fu-warn press"><AlertTriangle aria-hidden="true" />{logButtonText({ toCheck: toCheck.length, suggestions: suggestions.length, logLabel })}</button>
          : <button type="button" onClick={handleLogPlateMeal} disabled={saving || !componentSummary.complete || needsInventoryReview || editingFood || currentCalories <= 0} className="fu-scan-btn press">{saving ? "Saving meal…" : logLabel}</button>
      ) : undefined}
    >
      <input ref={cameraRef} type="file" aria-label="Take a meal photo" accept="image/*" capture="environment" className="hidden" disabled={scanning} onChange={onPicked} />
      <input ref={fileRef} type="file" aria-label="Choose a meal photo from gallery" accept="image/*" className="hidden" disabled={scanning} onChange={onPicked} />

      {preview && (
        <div className="fu-shot" data-live={scanning || revealing} data-revealing={revealing}>
          <i className="fu-blur" aria-hidden="true" style={{ backgroundImage: `url(${preview})` }} />
          <NextImage src={preview} alt="Your plate" fill unoptimized className="object-contain" />
          {scanning && (
            <>
              <i className="fu-grey" aria-hidden="true" style={{ backgroundImage: `url(${preview})` }} />
              <span className="fu-beam" aria-hidden="true"><i><OrbitHalo size={78} mood="thinking" /></i></span>
              <i className="fu-frame" aria-hidden="true" />
            </>
          )}
          {revealing && reveal && <ScanReveal steps={reveal} onDone={() => setReveal(null)} />}
          <button type="button" className="fu-shut press" aria-label="Close Scanner" onClick={handleClose}><X aria-hidden="true" /></button>
        </div>
      )}

      {!revealing && <div className="fu-found" data-photo={Boolean(preview)}>
        {/* 1. Take or choose a photo */}
        {!preview && !result && (
          <div className="fu-start">
            <div className="fu-view" aria-hidden="true"><i className="fu-frame" /><OrbitHalo size={132} mood="listening" /></div>
            <h2>Show me your plate</h2>
            <p>Get the whole meal in, in good light. I’ll name each dish and count it.</p>
            <button type="button" onClick={() => cameraRef.current?.click()} className="fu-scan-btn press"><Camera aria-hidden="true" /> Take photo</button>
            <button type="button" onClick={() => fileRef.current?.click()} className="fu-soft press"><Images aria-hidden="true" /> Choose from gallery</button>
          </div>
        )}

        {/* 2. Reading it */}
        {scanning && (
          <div className="fu-start fu-reading" role="status">
            <h2 key={scanStage}>{scanStage}</h2>
            <p>Orbit is looking at your plate</p>
          </div>
        )}

        {/* It could not be read */}
        {isPhotoUnavailable ? (
          <div className="fu-alert" role="alert">
            <p>Photo scan is busy. Try again, or type or speak your meal.</p>
            <div>
              {canRetryScan && <button type="button" className="fu-soft press" onClick={handleReanalyzeWithHint}>Try again</button>}
              <button type="button" className="fu-soft press" onClick={() => onSwitchToManual?.()}>Type meal</button>
              <button type="button" className="fu-soft press" onClick={() => onSwitchToVoice?.()}>Speak meal</button>
            </div>
          </div>
        ) : error && !scanning ? (
          <div className="fu-alert" role="alert">
            <p>{error}</p>
            {!result && (
              <div>
                {canRetryScan && <button type="button" className="fu-soft press" onClick={handleReanalyzeWithHint}>Try again</button>}
                <button type="button" className="fu-soft press" onClick={() => fileRef.current?.click()}>Choose another photo</button>
              </div>
            )}
          </div>
        ) : null}

        {result && !scanning && isNoFoodDetected && (
          <div className="fu-start">
            <OrbitHalo size={96} mood="encouraging" aria-hidden="true" />
            <h2>I can’t see a meal here</h2>
            <p>Tell me what’s on the plate and I’ll look again, or try a photo in better light.</p>
            <div className="fu-note">
              <label htmlFor="scan-nofood-hint">What’s on the plate?</label>
              <div>
                <input
                  id="scan-nofood-hint" type="text" enterKeyHint="go" placeholder="2 aloo parathas with curd" value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && hint.trim()) {
                      e.preventDefault();
                      handleReanalyzeWithHint();
                    }
                  }}
                />
              </div>
            </div>
            <button type="button" onClick={handleReanalyzeWithHint} disabled={!hint.trim()} className="fu-scan-btn press">Look again</button>
            <button type="button" onClick={() => fileRef.current?.click()} className="fu-soft press">Choose another photo</button>
          </div>
        )}

        {!result && !scanning && noteBox}

        {/* 3. Check it, then log it */}
        {reviewing && (
          <section aria-label="Meal scan details" ref={reviewRef} className="fu-review">
            <h2>{scanTitle}</h2>
            <p className="fu-mut">{componentSummary.complete && !suggestions.length ? "Portions are estimated. Change anything that looks off." : "Partial total. Some nutrition is still missing."}</p>
            <PlateRing calories={currentCalories} proteinG={currentProtein} carbsG={currentCarbs} fatG={currentFat} />
            {checkBanner && (
              <div role="alert" className="fu-check">
                <AlertTriangle aria-hidden="true" />
                <p><b>{checkBanner.title}</b> Check the name and amount of {checkBanner.names}.</p>
              </div>
            )}
            <ScanComponentEditor suggestions={suggestions} onSuggestionsChange={setSuggestions} rows={components} onChange={rows => { setComponents(rows); setError(""); }} onEditingChange={setEditingFood} />
            {asksForGhee(components) && (
              <div className="fu-ask" role="group" aria-label="Extra ghee or butter">
                <OrbitHalo size={56} mood="listening" aria-hidden="true" />
                <div>
                  <p><b>Any extra ghee or butter on top?</b> A photo can’t always show it.</p>
                  <div>
                    {([[0, "None"], [5, "1 tsp"], [15, "1 tbsp"]] as const).map(([grams, label]) => (
                      <button key={grams} type="button" className="press" disabled={editingFood} aria-pressed={grams ? ghee === grams : saidNoGhee && !ghee} onClick={() => pickGhee(grams)}>{label}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div className="fu-links">
              <button type="button" onClick={resetPlateState}>Scan again</button>
              <button type="button" onClick={() => onSwitchToManual?.({ name: detectedDishName, macros: { calories: currentCalories, proteinG: currentProtein, carbsG: currentCarbs, fatG: currentFat }, incomplete: !componentSummary.complete || needsInventoryReview })}>Enter manually</button>
            </div>
            {lastUploadedFileRef.current && <details><summary>Add a note for the scan</summary>{noteBox}</details>}
          </section>
        )}
      </div>}
    </Sheet>
  );
}
