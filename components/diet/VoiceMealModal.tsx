"use client";

import { notifyAiLimit } from "@/lib/ai/limitPrompt";
import { useState, useEffect, useRef } from "react";
import Sheet from "@/components/ui/Sheet";
import {
  Mic,
  Square,
  Loader2,
  X,
  Check,
  Trash2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useAudioRecorder, audioExt } from "@/hooks/useAudioRecorder";
import AudioWaveformVisualizer from "@/components/ui/AudioWaveformVisualizer";
import { resolveDishThumbnail } from "@/lib/diet/dishMatcher";
import type { MealMacros } from "@/types";

type Phase = "idle" | "recording" | "processing" | "review" | "error";

export interface ParsedMeal {
  name: string;
  macros: MealMacros;
}

export default function VoiceMealModal({
  onAdd,
  onClose,
}: {
  /** Saves the items and resolves with the ones that failed (empty when all saved). */
  onAdd: (meals: ParsedMeal[]) => Promise<ParsedMeal[]> | ParsedMeal[] | void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  const [meals, setMeals] = useState<ParsedMeal[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const savingRef = useRef(false);
  const processAbort = useRef<AbortController | null>(null);
  // Set by Cancel/Redo so a recording that finishes uploading afterwards is ignored.
  const cancelledRef = useRef(false);

  useEffect(() => () => processAbort.current?.abort(), []);

  const logAll = async () => {
    if (savingRef.current || meals.length === 0) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const failed = await onAdd(meals);
      if (Array.isArray(failed) && failed.length > 0) {
        // Keep only what didn’t save so the user can retry it.
        setMeals(failed);
        setSaveFailed(true);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const processAudio = async (blob: Blob) => {
    if (cancelledRef.current) return;
    const controller = new AbortController();
    processAbort.current = controller;
    try {
      const fd = new FormData();
      fd.append("audio", blob, `meal.${audioExt(blob.type)}`);
      const res = await fetch("/api/voice-meal", { method: "POST", body: fd, signal: controller.signal });
      notifyAiLimit(res);
      const data = await res.json();
      if (controller.signal.aborted || cancelledRef.current) return;
      if (data.error) {
        setError(data.error);
        setPhase("error");
        return;
      }
      setTranscript(data.transcript || "");
      setMeals(Array.isArray(data.meals) ? data.meals : []);
      setSaveFailed(false);
      setPhase("review");
    } catch {
      if (controller.signal.aborted) return;
      setError("Something went wrong processing your recording. Try again.");
      setPhase("error");
    }
  };

  const { seconds, start, stop, stream } = useAudioRecorder(processAudio);

  const startRecording = async () => {
    cancelledRef.current = false;
    setError("");
    const err = await start();
    if (err) {
      setError(err);
      setPhase("error");
    } else {
      setPhase("recording");
    }
  };

  const stopRecording = () => {
    stop();
    setPhase("processing");
  };

  const reset = () => {
    cancelledRef.current = true;
    processAbort.current?.abort();
    processAbort.current = null;
    setSaveFailed(false);
    setTranscript("");
    setMeals([]);
    setError("");
    setPhase("idle");
  };

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  const removeMeal = (i: number) => setMeals((prev) => prev.filter((_, idx) => idx !== i));

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(
    seconds % 60
  ).padStart(2, "0")}`;

  if (!mounted || typeof document === "undefined") {
    return null;
  }

  return (
    <Sheet
      title="Speak what you ate"
      eyebrow="NATURAL VOICE PARSER"
      onClose={onClose}
      closeLabel="Close voice logger"
      bodyClassName="space-y-4"
      headerActions={phase === "recording" ? (
        <span className="bg-[#C94A38]/10 text-[#B8432F] rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full bg-[#C94A38]" />
          Listening...
        </span>
      ) : undefined}
    >

        {/* ── Idle Phase ── */}
        {phase === "idle" && (
          <div className="text-center py-5">
            <button
              onClick={startRecording}
              type="button"
              aria-label="Start recording"
              className="w-16 h-16 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white shadow-[0_8px_28px_rgba(224,90,71,0.4)] my-5 flex items-center justify-center mx-auto transition-transform active:scale-95 cursor-pointer"
            >
              <Mic className="w-7 h-7" />
            </button>
            <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EA]">
              Tap the mic and say what you had
            </p>
            <div className="mt-2.5 max-w-[300px] mx-auto px-3.5 py-2 rounded-xl bg-[#F6F3EC] dark:bg-[#1C221E] border border-[#1C1917]/[0.06] dark:border-white/[0.07] text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed not-italic">
              2 rotis, 1 bowl dal tadka, 100g paneer bhurji & curd
            </div>
          </div>
        )}

        {/* ── Recording Phase (Apple Voice Memo 1:1) ── */}
        {phase === "recording" && (
          <div className="py-2 animate-fade-in space-y-4">
            {/* Top Timer & Status */}
            <div className="text-center">
              <span className="text-4xl sm:text-5xl font-mono font-bold tracking-tight text-[#1C1917] dark:text-[#F4F1EA] tabular-nums block">
                {mmss}
              </span>
              <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EA] mt-1">
                Listening... describe your meal
              </p>
              <span className="text-xs font-semibold text-[#B8432F] mt-1 inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#C94A38] animate-pulse" />
                Recording…
              </span>
            </div>

            {/* Apple Voice Memos Waveform Visualizer */}
            <div className="px-1">
              <AudioWaveformVisualizer stream={stream} isRecording={phase === "recording"} />
            </div>

            {/* Stop Action Button */}
            <div className="flex flex-col items-center justify-center pt-2">
              <button
                onClick={stopRecording}
                type="button"
                className="w-16 h-16 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
                aria-label="Stop recording"
              >
                <Square className="w-6 h-6 fill-current" />
              </button>
              <p className="text-xs text-[#6B645A] font-medium mt-2">
                Tap to finish
              </p>
            </div>
          </div>
        )}

        {/* ── Processing Phase ── */}
        {phase === "processing" && (
          <div className="text-center py-10">
            <Loader2 className="w-8 h-8 animate-spin text-[#2D6A4F] mx-auto" />
            <p className="font-serif text-lg text-[#1C1917] mt-4">
              Transcribing &amp; estimating macros…
            </p>
            <p className="text-xs text-[#57534E] mt-1">
              Picking out the dishes and estimating nutrition
            </p>
            <button
              onClick={reset}
              type="button"
              className="min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full px-5 text-xs font-semibold mt-5 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Cancel
            </button>
          </div>
        )}

        {/* ── Error Phase ── */}
        {phase === "error" && (
          <div className="text-center py-6">
            <p className="text-xs font-semibold text-[#B8432F] bg-[#FADCD5] p-3 rounded-2xl border border-[#E05A47]/20">
              {error}
            </p>
            <button
              onClick={reset}
              type="button"
              className="min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full px-4 py-2 text-xs font-semibold mt-4 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Try again
            </button>
          </div>
        )}

        {/* ── Review Phase ── */}
        {phase === "review" && (
          <div className="space-y-4">
            {transcript && (
              <div className="bg-[#F6F3EC] rounded-2xl p-4 border border-[#1C1917]/[0.05]">
                <p className="text-xs font-bold uppercase tracking-wider text-[#6B645A] mb-1">
                  TRANSCRIPT HEARD
                </p>
                <p className="font-serif italic text-sm text-[#1C1917] leading-relaxed">
                  “{transcript}”
                </p>
              </div>
            )}

            {meals.length === 0 ? (
              <div className="text-center py-6">
                <p className="font-serif text-base text-[#1C1917]">
                  Couldn’t identify specific foods
                </p>
                <p className="text-xs text-[#57534E] mt-1">
                  Try again and clearly name the dish or ingredients.
                </p>
              </div>
            ) : (
              <>
                {saveFailed ? (
                  <p role="alert" className="text-xs font-semibold text-[#B8432F] bg-[#FADCD5] p-3 rounded-2xl border border-[#E05A47]/20">
                    {meals.length === 1 ? "This item wasn’t saved." : "These items weren’t saved."} Check your connection and tap Log again.
                  </p>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#2D6A4F]">
                    <Sparkles className="w-3.5 h-3.5" /> AI estimated — review before logging
                  </div>
                )}

                <div className="space-y-2.5">
                  {meals.map((m, i) => {
                    const thumb = resolveDishThumbnail(m.name);
                    return (
                      <div
                        key={i}
                        className="bg-[#F6F3EC] rounded-[22px] p-3 border border-[#1C1917]/[0.05] flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-[#EFECE4]">
                            <img
                              src={thumb}
                              alt=""
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-xs text-[#1C1917] truncate leading-tight">
                              {m.name}
                            </p>
                            <p className="text-xs text-[#6B645A] mt-0.5 truncate">
                              {Math.round(Number(m.macros.calories) || 0)} kcal · {Math.round(Number(m.macros.carbsG) || 0)}g C · {Math.round(Number(m.macros.fatG) || 0)}g F
                            </p>
                            <span className="bg-[#D1FAE5] text-[#1B4332] text-xs font-bold px-2 py-0.2 rounded-full inline-block mt-1">
                              {Math.round(Number(m.macros.proteinG) || 0)}g protein
                            </span>
                          </div>
                        </div>

                        <button
                          onClick={() => removeMeal(i)}
                          type="button"
                          disabled={saving}
                          aria-label={`Remove ${m.name}`}
                          className="w-11 h-11 rounded-full flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] hover:bg-[#FADCD5] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          title="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="flex gap-2 pt-1">
              <button
                onClick={reset}
                type="button"
                disabled={saving}
                className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Redo
              </button>
              <button
                onClick={() => void logAll()}
                disabled={meals.length === 0 || saving}
                type="button"
                className="flex-1 min-h-11 bg-[#2D6A4F] hover:bg-[#1B4332] text-white rounded-full py-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#2D6A4F]"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {saving ? "Saving…" : saveFailed ? `Try again (${meals.length})` : meals.length === 1 ? "Log 1 item" : `Log all ${meals.length} items`}
              </button>
            </div>
          </div>
        )}
    </Sheet>
  );
}
