"use client";

import { notifyAiLimit } from "@/lib/ai/limitPrompt";
import React, { useState, useRef, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { getUserKey } from "@/lib/auth/userKey";
import { useSession } from "next-auth/react";
import {
  ArrowUp,
  RotateCcw,
  Dumbbell,
  Utensils,
  CheckSquare,
  TrendingUp,
  X,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Zap,
  CheckCircle2,
  Activity,
  Camera,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Square,
  User,
} from "lucide-react";
import { cn, todayString } from "@/lib/utils";
import { OrbitIcon, type OrbitState } from "@/components/orbit/OrbitMark";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import OrbitGot from "@/components/orbit/OrbitGot";
import OrbitSpeech from "@/components/orbit/OrbitSpeech";
import OrbitStart from "@/components/orbit/OrbitStart";
import { useOpening, type TimedOpening } from "@/components/orbit/useOpening";
import { useVoiceInput } from "@/components/orbit/useVoiceInput";
import { Orbit3DCore } from "@/components/orbit/Orbit3DCore";
import NotificationBell from "@/components/ui/NotificationBell";
import Logo from "@/components/ui/Logo";
import { OrbitRecommendationCard, OrbitInsightCard } from "@/components/orbit/OrbitActionCard";
import { getDietContext, getWorkoutContext, getTaskContext } from "@/lib/orbitContext";
import type {
  OrbitMessage,
  OrbitFocusMode,
  OrbitEntityContext,
  OrbitActionExecuted,
} from "@/types/orbit";
import { classifyOrbitIntent, type OrbitIntent } from "@/lib/orbit/intentClassifier";
import { measureOrbitViewport, orbitFixedTop, ORBIT_KEYBOARD_THRESHOLD } from "@/lib/orbit/viewport";
import Link from "next/link";
import Sheet from "@/components/ui/Sheet";
import { clearReadCache } from "@/lib/readCache";
import { OrbitHttpError, orbitErrorMessage } from "@/components/orbit/orbitErrors";
import { buttonClass } from "@/components/ui/Button";
import { ORBIT_CHAT_STATE_EVENT } from "@/lib/orbit/chatState";
import { takeForOrbit } from "@/lib/orbit/handoff";
import { readTold } from "@/lib/orbit/coachOpening";
import { gotCards, memoryCards } from "@/lib/orbit/gotCards";
import { haptic } from "@/lib/ui/haptics";

const MAX_INPUT_LENGTH = 4000;

interface OrbitViewProps {
  isOverlay?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  className?: string;
}

const STORAGE_KEY = "satat_orbit_session_msgs";

const FOCUS_MODES: Array<{
  id: OrbitFocusMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "all", label: "All Context", icon: Sparkles },
  { id: "workout", label: "Train", icon: Dumbbell },
  { id: "diet", label: "Fuel", icon: Utensils },
  { id: "tasks", label: "Plan", icon: CheckSquare },
  { id: "circadian", label: "Circadian", icon: Activity },
];

/** Orbit's own first words, as part of the chat. */
const openingMessage = (said: TimedOpening): OrbitMessage => ({
  id: `assistant-open-${Date.now()}`, role: "assistant", content: said.line, suggested_actions: said.replies, timestamp: Date.now(), type: "markdown",
});

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const QUICK_CHIPS = [
  {
    icon: TrendingUp,
    iconColor: "text-[#2D6A4F]",
    label: "Rate weekly volume",
    query: "Analyze my workout from last week and rate my structure and volume.",
  },
  {
    icon: Utensils,
    iconColor: "text-[#B8432F]",
    label: "Today's protein gap",
    query: "Review my protein intake today and calculate remaining protein gap.",
  },
  {
    icon: Zap,
    iconColor: "text-[#2D6A4F]",
    label: "Tomorrow's split",
    query: "Recommend tomorrow's workout split based on muscle groups trained this week.",
  },
  {
    icon: CheckCircle2,
    iconColor: "text-[#191D1A]",
    label: "Prioritize tasks",
    query: "Prioritize my pending tasks and recommend deep work focus blocks.",
  },
];

export function OrbitView({ isOverlay = false, isOpen = true, onClose, className }: OrbitViewProps) {
  const { data: session, status: sessionStatus } = useSession();
  const userId = getUserKey(session);
  // Send stays disabled (with a short "Connecting…" hint) until sign-in is ready.
  const isReady = sessionStatus !== "loading" && !!userId;
  const storageKey = userId ? `${STORAGE_KEY}:${encodeURIComponent(userId)}` : null;
  const searchParams = useSearchParams();
  const router = useRouter();
  const requestRef = useRef<AbortController | null>(null);
  const [messages, setMessages] = useState<OrbitMessage[]>([]);
  const [activeContext, setActiveContext] = useState<OrbitEntityContext>({});
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [focusMode, setFocusMode] = useState<OrbitFocusMode>("all");
  const [error, setError] = useState<string | null>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [isKeyboardActive, setIsKeyboardActive] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [iosViewport, setIosViewport] = useState<{ top: number; height: number } | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [orbitState, setOrbitState] = useState<OrbitState>("idle");
  // The reply Orbit is saying right now. Its cards and follow-ups wait until it has finished.
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const followRef = useRef(true);
  // Whose saved chat has been loaded.
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = useState<OrbitIntent>("GENERAL_COACHING");

  const transitionTimerRef = useRef<NodeJS.Timeout | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastAssistantMessageRef = useRef<HTMLDivElement>(null);
  const lastUserMessageRef = useRef<HTMLDivElement>(null);
  const loadingCardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const blurTimerRef = useRef<NodeJS.Timeout | null>(null);
  const initialHeightRef = useRef<number>(typeof window !== "undefined" ? window.innerHeight : 0);
  const lastWidthRef = useRef<number>(typeof window !== "undefined" ? window.innerWidth : 0);
  const lastFailedMessageRef = useRef<string | null>(null);
  const prevLoadingRef = useRef(false);
  const prevMessagesLengthRef = useRef(0);
  const wasOpenRef = useRef(isOpen);

  // Clean up any pending state transition timers on unmount
  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
      if (typeof document !== "undefined") {
        document.documentElement.removeAttribute("data-keyboard-open");
        document.body.removeAttribute("data-keyboard-open");
      }
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const scrollContainer = (
      container: HTMLDivElement | null,
      anchor: HTMLDivElement | null
    ) => {
      if (container) {
        if (typeof container.scrollTo === "function") {
          try {
            container.scrollTo({ top: container.scrollHeight, behavior });
            return;
          } catch {
            // Fall through to scrollTop / scrollIntoView
          }
        }
        container.scrollTop = container.scrollHeight;
        return;
      }
      if (anchor && typeof anchor.scrollIntoView === "function") {
        anchor.scrollIntoView({ behavior, block: "end" });
      }
    };

    scrollContainer(scrollContainerRef.current, messagesEndRef.current);
  }, []);

  const handleInputFocus = useCallback(() => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    scrollToBottom("smooth");
  }, [scrollToBottom]);

  const handleInputBlur = useCallback(() => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
    }
    blurTimerRef.current = setTimeout(() => {
      if (typeof window !== "undefined") {
        if (!inputRef.current || document.activeElement !== inputRef.current) {
          const stillResized = (window.innerWidth < 768 || window.matchMedia("(pointer: coarse)").matches) && !!window.visualViewport &&
            measureOrbitViewport({ baselineHeight: initialHeightRef.current, visualHeight: window.visualViewport.height, scale: window.visualViewport.scale }).keyboardOpen;
          setIsKeyboardActive(stillResized);
          if (!stillResized) {
            document.documentElement.removeAttribute("data-keyboard-open");
            document.body.removeAttribute("data-keyboard-open");
          }
          window.dispatchEvent(
            new CustomEvent("satat:keyboard-state", {
              detail: { open: stillResized, isOpen: stillResized },
            })
          );
        }
      }
    }, 120);
  }, []);

  // Handle mobile virtual keyboard dynamic resizing & bottom capsule dock coordination
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;

    initialHeightRef.current = window.innerHeight;
    lastWidthRef.current = window.innerWidth;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let wasKeyboardOpen = false;
    let viewportFrame = 0;

    const handleViewportChange = () => {
      // WebKit may briefly report a zero viewport during rotation.
      if (!Number.isFinite(vv.height) || vv.height <= 0) return;
      const isMobile = window.innerWidth < 768 || window.matchMedia("(pointer: coarse)").matches;

      if (!isMobile) {
        setViewportHeight(null);
        setIosViewport(null);
        setKeyboardOffset(0);
        setIsKeyboardActive(false);
        document.documentElement.removeAttribute("data-keyboard-open");
        document.body.removeAttribute("data-keyboard-open");
        return;
      }

      // Update baseline on orientation change (width change)
      if (window.innerWidth !== lastWidthRef.current) {
        lastWidthRef.current = window.innerWidth;
        initialHeightRef.current = window.innerHeight;
      }

      const headerHeight = window.innerWidth >= 768 && !isOverlay
        ? document.querySelector<HTMLElement>("[data-app-command-bar]")?.getBoundingClientRect().height ?? 64
        : 0;
      const { availableHeight, keyboardOpen, keyboardOffset: offset } = measureOrbitViewport({
        baselineHeight: initialHeightRef.current, visualHeight: vv.height, headerHeight, scale: vv.scale,
      });
      setKeyboardOffset(offset);
      setIsKeyboardActive(keyboardOpen);
      setViewportHeight(availableHeight);
      if (isIOS && !isOverlay && isOpen) {
        // WebKit can scroll both the page and overflow-hidden ancestors while
        // revealing a focused input. Keep only the message list scrollable.
        if (keyboardOpen || wasKeyboardOpen) {
          let ancestor = rootRef.current?.parentElement;
          while (ancestor && ancestor !== document.body) {
            if (ancestor.scrollTop) ancestor.scrollTop = 0;
            ancestor = ancestor.parentElement;
          }
          if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
        }
        // Read the offset after the scroll reset above, and only while the keyboard is open.
        setIosViewport({ top: orbitFixedTop({ keyboardOpen, offsetTop: vv.offsetTop, headerHeight }), height: availableHeight });
      } else {
        setIosViewport(null);
      }
      wasKeyboardOpen = keyboardOpen;

      if (keyboardOpen) {
        document.documentElement.setAttribute("data-keyboard-open", "true");
        document.body.setAttribute("data-keyboard-open", "true");
      } else {
        document.documentElement.removeAttribute("data-keyboard-open");
        document.body.removeAttribute("data-keyboard-open");
      }

      window.dispatchEvent(
        new CustomEvent("satat:keyboard-state", {
          detail: { open: keyboardOpen, isOpen: keyboardOpen },
        })
      );

      if (keyboardOpen) {
        setTimeout(() => {
          scrollToBottom("auto");
        }, 60);
      }
    };

    const scheduleViewportChange = () => {
      cancelAnimationFrame(viewportFrame);
      viewportFrame = requestAnimationFrame(handleViewportChange);
    };
    vv.addEventListener("resize", scheduleViewportChange);
    vv.addEventListener("scroll", scheduleViewportChange);
    window.addEventListener("resize", scheduleViewportChange);
    window.addEventListener("scroll", scheduleViewportChange);
    handleViewportChange();

    return () => {
      cancelAnimationFrame(viewportFrame);
      vv.removeEventListener("resize", scheduleViewportChange);
      vv.removeEventListener("scroll", scheduleViewportChange);
      window.removeEventListener("resize", scheduleViewportChange);
      window.removeEventListener("scroll", scheduleViewportChange);
    };
  }, [isOpen, isOverlay, scrollToBottom]);

  // Load in-session history & jump to latest message on initial open
  useEffect(() => {
    try {
      requestRef.current?.abort();
      requestRef.current = null;
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      setLoading(false); setSpeakingId(null); setInput(""); setError(null); setOrbitState("idle"); setFocusMode("all");
      lastFailedMessageRef.current = null;
      setMessages([]);
      sessionStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STORAGE_KEY);
      const saved = storageKey ? sessionStorage.getItem(storageKey) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          setTimeout(() => {
            scrollToBottom("auto");
          }, 50);
        }
      }
    } catch {
      // sessionStorage unavailable
    }
    setHistoryFor(storageKey);
  }, [scrollToBottom, storageKey]);

  // Save history
  const persistMessages = useCallback(
    (msgs: OrbitMessage[]) => {
      try {
        if (storageKey) sessionStorage.setItem(storageKey, JSON.stringify(msgs));
      } catch {
        // ignore
      }
    },
    [storageKey]
  );

  // Scroll to bottom when overlay re-opens
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened && messages.length > 0) {
      const timer = setTimeout(() => {
        scrollToBottom("auto");
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, messages.length, scrollToBottom]);

  // Auto-scroll to latest message whenever messages or loading indicator updates
  useEffect(() => {
    if (messages.length === 0 && !loading) {
      prevMessagesLengthRef.current = 0;
      prevLoadingRef.current = loading;
      return;
    }

    const hadMessages = prevMessagesLengthRef.current;
    prevMessagesLengthRef.current = messages.length;
    prevLoadingRef.current = loading;

    const behavior: ScrollBehavior = hadMessages === 0 && !loading ? "auto" : "smooth";
    const timer = setTimeout(() => {
      scrollToBottom(behavior);
    }, 50);

    return () => clearTimeout(timer);
  }, [messages, loading, scrollToBottom]);

  // Orbit is glad about a reply, and gladder for longer when something was saved. Then it settles.
  const showSuccess = useCallback((actions: OrbitMessage["action_executed"]) => {
    const savedSomething = gotCards(actions, todayString()).some((c) => c.ok);
    if (savedSomething) haptic("success");
    setOrbitState("success");
    transitionTimerRef.current = setTimeout(() => setOrbitState("idle"), savedSomething ? 2600 : 900);
  }, []);

  const startSpeaking = useCallback((id: string) => {
    followRef.current = true;
    setSpeakingId(id);
    setOrbitState("responding");
  }, []);

  // Keep new words in view, but never push the start of the reply off the top, and stop once the person scrolls.
  const followReply = useCallback(() => {
    const box = scrollContainerRef.current;
    const reply = lastAssistantMessageRef.current;
    if (!box || !reply || !followRef.current) return;
    const face = box.querySelector<HTMLElement>(".ob-face")?.offsetHeight ?? 0;
    const roomAbove = reply.getBoundingClientRect().top - box.getBoundingClientRect().top - face - 12;
    const by = Math.min(roomAbove, box.scrollHeight - box.clientHeight - box.scrollTop);
    if (by > 0) box.scrollTop += by;
  }, []);

  const dispatchMutationRefreshEvents = useCallback((data: any) => {
    if (typeof window === "undefined" || !data) return;

    const executedList: OrbitActionExecuted[] = Array.isArray(data.actions_executed)
      ? data.actions_executed
      : Array.isArray(data.action_executed)
      ? data.action_executed
      : data.action_executed
      ? [data.action_executed]
      : [];

    for (const act of executedList) {
      if (!act || act.status !== "success") continue;
      const domain =
        act.domain ||
        (act.type === "UPSERT_MEAL" || act.type === "MODIFY_MEAL" || act.type === "DELETE_MEAL"
          ? "meals"
          : act.type === "START_WORKOUT" ||
            act.type === "UPDATE_WORKOUT" ||
            act.type === "UPDATE_WORKOUT_SET" ||
            act.type === "ADD_EXERCISE" ||
            act.type === "DELETE_EXERCISE" ||
            act.type === "COMPLETE_WORKOUT"
          ? "workouts"
          : act.type === "LOG_RITUAL"
          ? "rituals"
          : act.type === "UPDATE_SPRINT_PROGRESS"
          ? "sprints"
          : "tasks");

      window.dispatchEvent(
        new CustomEvent("satat:data-refresh", {
          detail: {
            domain,
            type: act.type,
            details: act.details,
          },
        })
      );
    }
  }, []);

  // The spoken words land in the box, after anything already typed, so they can be checked before sending.
  const voice = useVoiceInput((words) => {
    setInput((now) => (now.trim() ? `${now.trim()} ${words}` : words).slice(0, MAX_INPUT_LENGTH));
    if (isDesktop) inputRef.current?.focus();
  });
  const voiceOn = voice.state !== "off";
  const { cancel: cancelVoice } = voice;
  useEffect(() => { if (!isOpen) cancelVoice(); }, [isOpen, cancelVoice]);

  const { day, opening, again, settle } = useOpening(userId, isOpen, session?.user?.name?.trim().split(/\s+/)[0] ?? "");

  // Send message
  const handleSend = useCallback(
    async (textToSend?: string) => {
      const text = (textToSend ?? input).trim();
      if (!text || loading || voiceOn || !userId) return;

      setError(null);
      const userMsg: OrbitMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        content: text,
        timestamp: Date.now(),
        type: "text",
      };

      // An answer belongs under the question Orbit opened with.
      const asked = messages.length === 0 && opening?.replies.length ? opening : null;
      const nextMessages = [...messages, ...(asked ? [openingMessage(asked)] : []), userMsg];
      if (asked) settle(asked);
      setMessages(nextMessages);
      persistMessages(nextMessages);
      lastFailedMessageRef.current = text;
      setInput("");
      setLoading(true);
      setSpeakingId(null);
      setOrbitState("thinking");
      setPendingIntent(classifyOrbitIntent(text));
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);

      // Reset textarea height
      if (inputRef.current) {
        inputRef.current.style.height = "auto";
      }

      const controller = new AbortController();
      requestRef.current = controller;
      try {
        const dietContext = getDietContext();
        const workoutContext = getWorkoutContext();
        const taskContext = getTaskContext();

        const payloadMessages = nextMessages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await fetch("/api/aria", {
          signal: controller.signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: payloadMessages,
            mode: focusMode === "all" ? null : focusMode,
            clientDate: todayString(),
          timezone: timezone(),
            activeContext,
            dietContext,
            workoutContext,
            taskContext,
          }),
        });
        notifyAiLimit(res);

        if (!res.ok) {
          throw new OrbitHttpError(res.status, res.status === 429 ? (await res.json().catch(() => null))?.error : undefined);
        }

        const data = await res.json();
        if (controller.signal.aborted) return;

        if (data.activeContext) {
          setActiveContext((prev) => ({ ...prev, ...data.activeContext }));
        }

        dispatchMutationRefreshEvents(data);

        const assistantMsg: OrbitMessage = {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: data.reply || data.message || "I encountered an issue processing your request.",
          action_executed: data.action_executed ?? null,
          suggested_actions: data.suggested_actions ?? [],
          memory: data.memory,
          activeContext: data.activeContext,
          timestamp: Date.now(),
          type: "markdown",
        };

        const updated = [...nextMessages, assistantMsg];
        setMessages(updated);
        persistMessages(updated);
        lastFailedMessageRef.current = null;

        startSpeaking(assistantMsg.id);
        if (data.memory?.promised?.length || opening?.promiseId) again();
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === "AbortError") return;
        setError(orbitErrorMessage(err));
        setOrbitState("error");
      } finally {
        // Orbit may have changed data even when the reply was lost or cancelled.
        clearReadCache();
        if (requestRef.current === controller) setLoading(false);
      }
    },
    [
      input,
      loading,
      voiceOn,
      messages,
      focusMode,
      userId,
      persistMessages,
      activeContext,
      dispatchMutationRefreshEvents,
      startSpeaking,
      opening,
      settle,
      again,
    ]
  );

  // Retry sending the last user message without duplicating it in the message list
  const handleRetry = useCallback(async () => {
    if (loading || !userId) return;

    // Find the latest user message in the current conversation
    const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
    if (lastUserIndex === -1 && !lastFailedMessageRef.current) {
      return;
    }

    let payloadMessages: Array<{ role: string; content: string }>;
    let baseMessages = messages;
    let intentText = "";

    if (lastUserIndex !== -1) {
      payloadMessages = messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      intentText = messages[lastUserIndex].content;
    } else {
      const text = lastFailedMessageRef.current!;
      intentText = text;
      const userMsg: OrbitMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        content: text,
        timestamp: Date.now(),
        type: "text",
      };
      baseMessages = [...messages, userMsg];
      setMessages(baseMessages);
      persistMessages(baseMessages);
      payloadMessages = baseMessages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
    }

    setError(null);
    setLoading(true);
    setSpeakingId(null);
    setOrbitState("thinking");
    setPendingIntent(classifyOrbitIntent(intentText));
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);

    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const dietContext = getDietContext();
      const workoutContext = getWorkoutContext();
      const taskContext = getTaskContext();

        const res = await fetch("/api/aria", {
          signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: payloadMessages,
          mode: focusMode === "all" ? null : focusMode,
          clientDate: todayString(),
          timezone: timezone(),
          activeContext,
          dietContext,
          workoutContext,
          taskContext,
        }),
      });
        notifyAiLimit(res);

      if (!res.ok) {
        throw new OrbitHttpError(res.status, res.status === 429 ? (await res.json().catch(() => null))?.error : undefined);
      }

      const data = await res.json();
      if (controller.signal.aborted) return;

      if (data.activeContext) {
        setActiveContext((prev) => ({ ...prev, ...data.activeContext }));
      }

      dispatchMutationRefreshEvents(data);

      const assistantMsg: OrbitMessage = {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: data.reply || data.message || "I encountered an issue processing your request.",
        action_executed: data.action_executed ?? null,
        suggested_actions: data.suggested_actions ?? [],
        memory: data.memory,
        activeContext: data.activeContext,
        timestamp: Date.now(),
        type: "markdown",
      };

      const updated = [...baseMessages, assistantMsg];
      setMessages(updated);
      persistMessages(updated);
      lastFailedMessageRef.current = null;

      startSpeaking(assistantMsg.id);
      if (data.memory?.promised?.length || opening?.promiseId) again();
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") return;
      setError(orbitErrorMessage(err));
      setOrbitState("error");
    } finally {
      // Orbit may have changed data even when the reply was lost or cancelled.
      clearReadCache();
      if (requestRef.current === controller) setLoading(false);
    }
  }, [loading, userId, messages, focusMode, persistMessages, activeContext, dispatchMutationRefreshEvents, startSpeaking, opening, again]);

  // With a chat already going, Orbit asks how it went there, once, and only with news from after the last message.
  useEffect(() => {
    const newest = messages[messages.length - 1];
    if (!newest || !userId || historyFor !== storageKey || loading || error || speakingId || voiceOn) return;
    if (!opening?.promiseId || !opening.key || opening.at < (newest.timestamp ?? 0) || readTold(userId)[opening.key]) return;
    const said = openingMessage(opening);
    const updated = [...messages, said];
    settle(opening);
    setMessages(updated);
    persistMessages(updated);
    startSpeaking(said.id);
  }, [messages, userId, historyFor, storageKey, loading, error, speakingId, voiceOn, opening, settle, persistMessages, startSpeaking]);

  // Clear conversation / Reset chat
  const handleReset = () => {
    requestRef.current?.abort();
    setLoading(false);
    lastFailedMessageRef.current = null;
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    setMessages([]);
    setSpeakingId(null);
    setError(null);
    setInput("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    setOrbitState("idle");
    try {
      if (storageKey) sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };
  // Header "Reset chat" asks first when there is something to lose.
  const [confirmReset, setConfirmReset] = useState(false);
  const handleResetChat = () => {
    if (messages.length > 0 || loading || !!error) setConfirmReset(true);
    else handleReset();
  };

  // Stop a reply that is still on its way.
  const handleStop = () => {
    const controller = requestRef.current;
    if (!controller) return;
    controller.abort();
    requestRef.current = null;
    setLoading(false);
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    setOrbitState("idle");
    inputRef.current?.focus();
  };

  // Tools menu: close on outside tap and after choosing an action.
  const toolsRef = useRef<HTMLDetailsElement>(null);
  const closeTools = () => { if (toolsRef.current) toolsRef.current.open = false; };
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const el = toolsRef.current;
      if (el?.open && !el.contains(event.target as Node)) el.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const el = toolsRef.current;
      if (event.key === "Escape" && el?.open) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  const goTo = (href: string) => { closeTools(); router.push(href); };

  const [avatarFailed, setAvatarFailed] = useState(false);
  const avatarImage = session?.user?.image && !avatarFailed ? session.user.image : null;
  const avatarInitial = session?.user?.name?.trim().charAt(0).toUpperCase();

  const resetRef = useRef(handleReset);
  resetRef.current = handleReset;
  useEffect(() => {
    const reset = () => resetRef.current();
    window.addEventListener("satat:reset-orbit", reset);
    return () => {
      window.removeEventListener("satat:reset-orbit", reset);
      requestRef.current?.abort();
    };
  }, []);
  // A message typed in the "What did you do?" sheet is sent here, once the saved chat is back on screen.
  useEffect(() => {
    if (!isReady || !storageKey || historyFor !== storageKey) return;
    const message = takeForOrbit();
    if (message) void handleSend(message);
  }, [isReady, storageKey, historyFor, handleSend]);
  // An example from the start screen goes into the box, ready to be changed.
  const fillInput = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      const box = inputRef.current;
      if (!box) return;
      box.style.height = "auto";
      box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
      box.focus();
      box.setSelectionRange(text.length, text.length);
    });
  };
  const query = searchParams?.get("q") || "";
  useEffect(() => {
    if (query) {
      setInput(query);
      inputRef.current?.focus();
    }
  }, [query]);
  // A question that arrives already typed is shown whole, as if the user had typed it.
  useEffect(() => {
    const box = inputRef.current;
    if (!box || !query || input !== query) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
  }, [input, query]);

  // Keyboard Enter handler
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    voice.clearError();
  };
  // The box grows with its words, typed or spoken.
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = "auto";
    if (input) box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
  }, [input]);

  const hasConversation = messages.length > 0 || loading || !!error;
  // The app header shows its "New Chat" button only while a conversation is going.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(ORBIT_CHAT_STATE_EVENT, { detail: { active: hasConversation } }));
  }, [hasConversation]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent(ORBIT_CHAT_STATE_EVENT, { detail: { active: false } })); }, []);

  // On phones Orbit sits above its newest reply, so its face always goes with what it just said or did.
  const last = messages[messages.length - 1];
  const finishSpeaking = () => {
    if (!speakingId) return;
    setSpeakingId(null);
    showSuccess(last?.action_executed);
    // The cards are on screen after this, so follow once more.
    setTimeout(followReply, 60);
  };
  const savedNow = !loading && last?.role === "assistant" && gotCards(last.action_executed, todayString()).some((c) => c.ok);
  const face = (
    <div key="orbit-face" className="ob-face" aria-hidden="true">
      <OrbitHalo
        size={92} state={orbitState}
        mood={orbitState === "success" && savedNow ? "celebrating" : orbitState === "idle" && savedNow ? "happy" : undefined}
      />
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={cn("ob orbit-view-root orbit-chat flex flex-col h-full w-full max-w-none min-w-0 min-h-0 overflow-hidden relative", className)}
      data-empty={!hasConversation}
      data-keyboard-open={isKeyboardActive || keyboardOffset > 0}
      data-short={viewportHeight !== null && viewportHeight < 400}
      data-overlay={isOverlay}
      style={{
        "--orbit-visible-height": viewportHeight === null ? "100dvh" : `${viewportHeight}px`,
        "--orbit-keyboard-overlap": `${Math.max(0, keyboardOffset - ORBIT_KEYBOARD_THRESHOLD)}px`,
        ...(iosViewport
          ? { position: "fixed", top: iosViewport.top, left: "var(--orbit-shell-inset)", width: "calc(100% - var(--orbit-shell-inset))", height: iosViewport.height, maxHeight: iosViewport.height }
          : viewportHeight ? { height: viewportHeight, maxHeight: viewportHeight } : {}),
      } as React.CSSProperties & Record<"--orbit-visible-height" | "--orbit-keyboard-overlap", string>}
    >
      <h1 className="sr-only">Orbit</h1>
      {/* One compact breadcrumb header on phones; the shared app header handles larger screens. */}
      <header className={cn("orbit-chat-header", !isOverlay && "md:hidden")} aria-label="Orbit header">
        <div className="flex items-center gap-2 min-w-0">
          <Logo size={32} />
          <span className="text-sm whitespace-nowrap"><strong>SATAT</strong><span className="mx-1.5 opacity-50">/</span>Orbit</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasConversation && (
            <button type="button" onClick={handleResetChat} aria-label="Reset chat" title="New Chat" className="orbit-chat-icon-button">
              <RotateCcw className="w-4 h-4" /><span className="sr-only">New Chat</span>
            </button>
          )}
          <NotificationBell />
          {/* Phones hide the app header here, so this is the way to Settings and Sign out. */}
          <Link href="/dashboard/settings" aria-label="Settings and account" className="orbit-chat-avatar-link">
            <span className="orbit-chat-avatar" aria-hidden>
              {avatarImage ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={avatarImage} alt="" onError={() => setAvatarFailed(true)} className="w-full h-full object-cover" />
              ) : avatarInitial ? avatarInitial : <User className="w-4 h-4" />}
            </span>
          </Link>
          {isOverlay && onClose && <button type="button" onClick={onClose} aria-label="Close Orbit" className="orbit-chat-icon-button"><X className="w-4 h-4" /></button>}
        </div>
      </header>

      <div className="orbit-chat-workspace">
        {!hasConversation ? (
          <div className="orbit-chat-start">
            <div className="orbit-chat-start-inner">
              <div className="orbit-chat-welcome" aria-label="Orbit companion">
                <Orbit3DCore size={184} state={orbitState} watchPointer />
              </div>
              <OrbitStart userId={userId} day={day} opening={opening} disabled={loading || voiceOn || !isReady} onAsk={handleSend} onFill={fillInput} />
              {/* Desktop keeps its row of questions; phones have the three above. */}
              <div className="orbit-chat-suggestions max-lg:hidden" aria-label="Suggested questions">
                {QUICK_CHIPS.map((chip) => {
                  const Icon = chip.icon;
                  return <button key={chip.label} type="button" disabled={loading || voiceOn || !isReady} onClick={() => handleSend(chip.query)} className="orbit-chat-suggestion">
                    <Icon className="w-4 h-4 shrink-0" /><span>{chip.label}</span>
                  </button>;
                })}
              </div>
            </div>
          </div>
        ) : (
          <div ref={scrollContainerRef} className="orbit-chat-messages" role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions text" aria-busy={loading}
            onWheel={() => { followRef.current = false; }} onTouchMove={() => { followRef.current = false; }}>
            <div className="orbit-chat-transcript">
              {messages.flatMap((m, idx) => {
                const isLastAssistant = m.role === "assistant" && idx === messages.length - 1;
                const isLastUser = m.role === "user" && (idx === messages.length - 1 || idx === messages.length - 2);
                return [isLastAssistant && face, (
                  <article key={m.id} ref={isLastAssistant ? lastAssistantMessageRef : isLastUser ? lastUserMessageRef : undefined}
                    className={cn("orbit-chat-message", m.role === "user" ? "orbit-chat-message--user" : "orbit-chat-message--assistant")}
                    aria-label={m.role === "user" ? "You" : "Orbit"}>
                    {m.role === "user" ? <p className="orbit-chat-user-text">{m.content}</p> : <>
                      <OrbitSpeech text={m.content} live={m.id === speakingId} onGrow={followReply} onDone={finishSpeaking} />
                      {m.id !== speakingId && <OrbitGot cards={[...gotCards(m.action_executed, todayString()), ...memoryCards(m.memory, todayString())]} />}
                      {m.recommendation && <OrbitRecommendationCard recommendation={m.recommendation} onExecuteAction={(act) => { if (act.href && act.href.startsWith("/") && !act.href.startsWith("//")) router.push(act.href); }} />}
                      {m.insight && <OrbitInsightCard insight={m.insight} />}
                      {m.suggested_actions && m.suggested_actions.length > 0 && isLastAssistant && m.id !== speakingId && (
                        <div className="orbit-chat-followups">{m.suggested_actions.map((act, index) => (
                          <button key={index} type="button" disabled={loading || voiceOn || !isReady} onClick={() => handleSend(act.prompt)} className="orbit-chat-suggestion">{act.label}</button>
                        ))}</div>
                      )}
                    </>}
                  </article>
                ), m.role === "user" && idx === messages.length - 1 && face];
              })}
              {loading && <div ref={loadingCardRef} className="orbit-chat-thinking" role="status">
                <OrbitIcon size={28} state={orbitState === "responding" ? "responding" : "thinking"} className="max-lg:hidden" />
                <span>{pendingIntent === "HISTORICAL_ANALYSIS" ? "Reviewing your recent activity…" : "Thinking…"}</span>
              </div>}
              {error && <div className="orbit-chat-error" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0" /><span>{error}</span>
                <button type="button" onClick={handleRetry} disabled={loading || !isReady} className="orbit-chat-suggestion"><RefreshCw className="w-3.5 h-3.5" />Retry</button>
              </div>}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        <section className="orbit-chat-composer" aria-label="Message composer">
          {voice.error && <p className="ob-voice-error" role="alert">{voice.error}</p>}
          <span className="sr-only" role="status">{voice.state === "listening" ? "Listening" : voice.state === "reading" ? "Writing down what you said" : ""}</span>
          <form className="orbit-chat-input-shell" onSubmit={(event) => { event.preventDefault(); handleSend(); }}>
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onFocus={handleInputFocus}
              onBlur={handleInputBlur}
              maxLength={MAX_INPUT_LENGTH}
              enterKeyHint="send"
              placeholder={voice.state === "listening" ? "Listening…" : voice.state === "reading" ? "Writing it down…" : isDesktop ? "Ask Orbit anything" : "Ask or tell me…"}
              aria-label={isDesktop ? "Ask Orbit desktop" : "Ask Orbit"}
              className="orbit-chat-input"
            />
            <div className="orbit-chat-input-actions">
              <details ref={toolsRef} className="orbit-chat-tools">
                <summary className="orbit-chat-icon-button" aria-label="Chat options" title="Chat options"><Plus className="w-5 h-5" /></summary>
                <div className="orbit-chat-tools-menu">
                  <label className="orbit-chat-context-label">Context
                    <select aria-label="Conversation context" value={focusMode} onChange={(event) => setFocusMode(event.target.value as OrbitFocusMode)}>
                      {FOCUS_MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={() => goTo("/dashboard/diet?action=scan")}><Camera className="w-4 h-4" />Camera Scan</button>
                  <button type="button" disabled={voiceOn || loading} onClick={() => { closeTools(); void voice.start(); }}><Mic className="w-4 h-4" />Voice Input</button>
                  <button type="button" disabled aria-label="File attachments are not available; use Camera Scan for meal photos"><Paperclip className="w-4 h-4" />Attach file</button>
                </div>
              </details>
              <div className="orbit-chat-send-group">
                {!isReady && <span className="orbit-chat-connecting" role="status">Connecting…</span>}
                {!loading && !voiceOn && !input.trim() && (
                  <button type="button" onClick={() => void voice.start()} aria-label="Speak to Orbit" title="Speak to Orbit" className="orbit-chat-icon-button"><Mic className="w-5 h-5" /></button>
                )}
                {voiceOn ? (
                  <button type="button" onClick={voice.stop} disabled={voice.state !== "listening"} aria-label="Finish speaking" className="ob-voice press">
                    {voice.state === "listening" ? <Square className="w-3.5 h-3.5" fill="currentColor" aria-hidden /> : <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
                    {voice.state === "listening" && <span aria-hidden>{`${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, "0")}`}</span>}
                  </button>
                ) : loading ? (
                  <button type="button" onClick={handleStop} aria-label="Stop reply" className="orbit-chat-send"><Square className="icon-in w-4 h-4" fill="currentColor" /></button>
                ) : (
                  <button type="submit" disabled={!input.trim() || !isReady} aria-label="Send message" className="orbit-chat-send"><ArrowUp className="icon-in w-5 h-5" /></button>
                )}
              </div>
            </div>
          </form>
        </section>
      </div>

      {confirmReset && (
        <Sheet
          variant="dialog"
          title="Start a new chat?"
          onClose={() => setConfirmReset(false)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmReset(false)} className={buttonClass({ variant: "soft" })}>Cancel</button>
              <button type="button" onClick={() => { setConfirmReset(false); handleReset(); }} className={buttonClass({ variant: "accent" })}>New chat</button>
            </div>
          }
        >
          <p className="text-sm text-[#57534E] dark:text-[#9CA39E]">This clears the current conversation. Anything Orbit already logged for you stays saved.</p>
        </Sheet>
      )}
    </div>
  );
}

export default OrbitView;
