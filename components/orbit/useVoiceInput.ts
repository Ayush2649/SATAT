"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { audioExt, useAudioRecorder } from "@/hooks/useAudioRecorder";
import { notifyAiLimit } from "@/lib/ai/limitPrompt";

export type VoiceState = "off" | "starting" | "listening" | "reading";
export const MAX_VOICE_SECONDS = 60;
/** A shorter recording is a slip of the finger, not a message. */
const MIN_VOICE_MS = 600;

/** The chat's mic: records, turns speech into words and hands them over. It never sends the message itself. */
export function useVoiceInput(onWords: (words: string) => void) {
  const [state, setState] = useState<VoiceState>("off");
  const [error, setError] = useState<string | null>(null);
  const startedAt = useRef(0);
  const request = useRef<AbortController | null>(null);
  const ignore = useRef(false);

  const read = async (blob: Blob) => {
    if (ignore.current || Date.now() - startedAt.current < MIN_VOICE_MS) { setState("off"); return; }
    const controller = new AbortController();
    request.current = controller;
    setState("reading");
    try {
      const body = new FormData();
      body.append("audio", blob, `voice.${audioExt(blob.type)}`);
      const res = await fetch("/api/orbit/voice", { method: "POST", body, signal: controller.signal });
      notifyAiLimit(res);
      const data = await res.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!res.ok) setError(data?.error || "I couldn't hear that properly. Try again, or type it.");
      else if (!data?.text) setError("I didn't catch any words. Try again, closer to the mic.");
      else onWords(data.text);
    } catch {
      if (controller.signal.aborted) return;
      setError("I couldn't hear that properly. Check your connection and try again.");
    }
    setState("off");
  };

  const recorder = useAudioRecorder(read);
  const { seconds, stop } = recorder;
  const stopRef = useRef(stop);
  stopRef.current = stop;

  const start = async () => {
    if (state !== "off") return;
    ignore.current = false;
    setError(null);
    setState("starting");
    const problem = await recorder.start();
    if (ignore.current) return;
    if (problem) { setError(problem.replace("type your meal", "type instead")); setState("off"); return; }
    startedAt.current = Date.now();
    setState("listening");
  };

  const cancel = useCallback(() => {
    ignore.current = true;
    request.current?.abort();
    stopRef.current();
    setState("off");
    setError(null);
  }, []);

  useEffect(() => {
    if (state === "listening" && seconds >= MAX_VOICE_SECONDS) stopRef.current();
  }, [state, seconds]);
  useEffect(() => () => { ignore.current = true; request.current?.abort(); }, []);

  return { state, seconds, error, start, stop, cancel, clearError: () => setError(null) };
}
