"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dumbbell, ExternalLink, PlayCircle, Square } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { AskOrbit } from "@/components/workout/OrbitHint";
import { buttonClass } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/useReducedMotion";
import {
  findExerciseGuide,
  loadExerciseGuideDetails,
  exerciseVideoSearchUrl,
  exerciseVideoEmbedUrl,
  exerciseVideoWatchUrl,
  type ExerciseGuideDetails,
  type ExerciseGuideMatch,
} from "@/lib/workouts/exerciseGuides";

const SIZE = {
  sm: "w-11 h-11",
  md: "w-12 h-12",
} as const;

/**
 * The tile beside an exercise name: the exercise's start photo when we have
 * one, otherwise the dumbbell. Tapping it opens the How to do it sheet.
 */
export function ExerciseThumb({ name, size = "sm" }: { name: string; size?: keyof typeof SIZE }) {
  const guide = useMemo(() => findExerciseGuide(name), [name]);
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const showPhoto = guide && guide.photos.length > 0 && !broken;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`How to do ${name}`}
        className={cn(
          "press relative shrink-0 rounded-xl overflow-hidden flex items-center justify-center cursor-pointer",
          "bg-[#E0F2E9] text-[#2D6A4F] dark:bg-[#1E2621] dark:text-[#6EE7B7]",
          "ring-1 ring-inset ring-[#1C1917]/[0.06] dark:ring-white/10",
          SIZE[size],
        )}
      >
        {showPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={guide.photos[0]}
            alt=""
            width={96}
            height={96}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <Dumbbell className={size === "md" ? "w-5 h-5" : "w-4 h-4"} aria-hidden="true" />
        )}
      </button>
      {open && <ExerciseGuideSheet name={name} guide={guide} onClose={() => setOpen(false)} />}
    </>
  );
}

function titleCase(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ExerciseGuideSheet({
  name,
  guide,
  onClose,
}: {
  name: string;
  guide: ExerciseGuideMatch | null;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<ExerciseGuideDetails | null>(null);
  const [loading, setLoading] = useState(Boolean(guide));
  const [playing, setPlaying] = useState(false);
  const mediaRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const hasPhotos = Boolean(guide && guide.photos.length > 0);

  const play = () => {
    setPlaying(true);
    mediaRef.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  };

  useEffect(() => {
    if (!guide) return;
    let alive = true;
    loadExerciseGuideDetails(guide.id).then((d) => {
      if (!alive) return;
      setDetails(d);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [guide]);

  const muscles = details ? details.muscles.map(titleCase).join(", ") : undefined;

  return (
    <Sheet
      eyebrow="How to do it"
      title={name}
      description={muscles ? `Works: ${muscles}` : undefined}
      onClose={onClose}
      size="md"
      bodyClassName="space-y-4"
      footer={guide?.video ? (
        playing ? (
          <button
            type="button"
            onClick={() => setPlaying(false)}
            className={cn(buttonClass({ variant: "soft", size: "md" }), "w-full")}
          >
            <Square className="w-4 h-4" aria-hidden="true" />
            {hasPhotos ? "Stop video, show photos" : "Stop video"}
          </button>
        ) : (
          <button
            type="button"
            onClick={play}
            className={cn(buttonClass({ variant: "accent", size: "md" }), "w-full")}
          >
            <PlayCircle className="w-4 h-4" aria-hidden="true" />
            Play video
          </button>
        )
      ) : (
        <a
          href={exerciseVideoSearchUrl(name)}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonClass({ variant: "accent", size: "md" }), "w-full")}
        >
          <PlayCircle className="w-4 h-4" aria-hidden="true" />
          Watch a video
        </a>
      )}
    >
      {guide ? (
        <>
          <div ref={mediaRef} className="scroll-mt-4">
            {playing && guide?.video ? (
              <VideoPlayer name={name} video={guide.video} />
            ) : hasPhotos ? (
              <PhotoLoop guide={guide} name={name} />
            ) : guide.video ? (
              <button
                type="button"
                onClick={play}
                className="press w-full aspect-video rounded-2xl bg-[#1C1917] dark:bg-[#101412] text-white flex flex-col items-center justify-center gap-2 cursor-pointer"
              >
                <PlayCircle className="w-10 h-10" aria-hidden="true" />
                <span className="text-sm font-semibold whitespace-nowrap">Play the form video</span>
              </button>
            ) : null}
          </div>
          {guide.similar && (
            <p className="text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
              {guide.video ? "The photos and video show" : "These show"} {guide.name}, a close version of this exercise. The movement is the same.
            </p>
          )}
          {loading ? (
            <div className="space-y-2" aria-hidden="true">
              <div className="h-3 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] w-11/12" />
              <div className="h-3 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] w-9/12" />
              <div className="h-3 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] w-10/12" />
            </div>
          ) : details && details.steps.length > 0 ? (
            <ol className="space-y-2.5">
              {details.steps.map((step, i) => (
                <li key={i} className="flex gap-3 text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EA]">
                  <span
                    aria-hidden="true"
                    className="w-6 h-6 shrink-0 rounded-full bg-[#E0F2E9] dark:bg-[#1E2621] text-[#2D6A4F] dark:text-[#6EE7B7] text-xs font-bold flex items-center justify-center tabular-nums"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0">{step}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-[#57534E] dark:text-[#9CA39E]">The steps did not load. Watch a video to see the form.</p>
          )}
          {!hasPhotos ? null : guide.credit ? (
            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E]">
              <a href={guide.credit.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                {guide.credit.text}
              </a>
              {" · "}
              <a href={guide.credit.licenseHref} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                {guide.credit.license}
              </a>
            </p>
          ) : (
            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E]">Photos: free-exercise-db (public domain)</p>
          )}
        </>
      ) : (
        <div className="rounded-2xl bg-[#F6F3EC] dark:bg-[#101412] p-5 text-center">
          <Dumbbell className="w-8 h-8 mx-auto mb-2 text-[#2D6A4F] dark:text-[#6EE7B7] opacity-70" aria-hidden="true" />
          <p className="text-sm text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
            No photos for this exercise yet. Watch a video to see the form.
          </p>
        </div>
      )}
      <AskOrbit question={`How do I do ${name} safely, and what weight should I start with?`}>Still not sure? Ask Orbit</AskOrbit>
    </Sheet>
  );
}

/**
 * The form video. Rendered only after the user taps play, so YouTube is not
 * contacted just by opening the sheet. Shorts get a tall frame.
 */
function VideoPlayer({ name, video }: { name: string; video: NonNullable<ExerciseGuideMatch["video"]> }) {
  return (
    <div className="space-y-2">
      <div
        className={cn(
          "relative mx-auto overflow-hidden rounded-2xl bg-black",
          video.short ? "aspect-[9/16] h-[min(60dvh,520px)]" : "aspect-video w-full",
        )}
      >
        <iframe
          src={exerciseVideoEmbedUrl(video.id)}
          title={`${name}: form video`}
          className="absolute inset-0 w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
      <a
        href={exerciseVideoWatchUrl(video)}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-11 inline-flex items-center gap-1.5 text-xs font-semibold text-[#2D6A4F] dark:text-[#6EE7B7] underline underline-offset-2 whitespace-nowrap"
      >
        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        Video not playing? Open on YouTube
      </a>
    </div>
  );
}

/** Start and end photos. Fades between them; side by side when motion is reduced. */
function PhotoLoop({ guide, name }: { guide: ExerciseGuideMatch; name: string }) {
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(0);

  const single = guide.photos.length < 2;

  useEffect(() => {
    if (reduced || single) return;
    const t = window.setInterval(() => setFrame((f) => (f === 0 ? 1 : 0)), 1400);
    return () => window.clearInterval(t);
  }, [reduced, single]);

  const labels = ["Start", "End"] as const;

  if (single) {
    return (
      <div className="relative aspect-[3/2] rounded-2xl overflow-hidden bg-[#EFECE4] dark:bg-[#1E2621]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={guide.photos[0]} alt={`${name}: how it looks`} className="w-full h-full object-cover" />
      </div>
    );
  }

  if (reduced) {
    return (
      <div className="grid grid-cols-2 gap-2">
        {guide.photos.map((src, i) => (
          <figure key={src} className="relative aspect-[3/2] rounded-xl overflow-hidden bg-[#EFECE4] dark:bg-[#1E2621]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${name}: ${labels[i].toLowerCase()} position`} className="w-full h-full object-cover" />
            <figcaption className="absolute left-2 bottom-2 rounded-full bg-black/60 text-white text-xs font-bold px-2 py-0.5">
              {labels[i]}
            </figcaption>
          </figure>
        ))}
      </div>
    );
  }

  return (
    <div className="relative aspect-[3/2] rounded-2xl overflow-hidden bg-[#EFECE4] dark:bg-[#1E2621]">
      {guide.photos.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt={i === 0 ? `${name}: start and end positions` : ""}
          aria-hidden={i === 0 ? undefined : true}
          className={cn(
            "absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
            frame === i ? "opacity-100" : "opacity-0",
          )}
        />
      ))}
      <span
        aria-hidden="true"
        className="absolute left-3 bottom-3 rounded-full bg-black/60 text-white text-xs font-bold px-2.5 py-1 tabular-nums"
      >
        {labels[frame]}
      </span>
    </div>
  );
}
