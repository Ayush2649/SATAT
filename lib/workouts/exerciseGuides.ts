import guideIndex from "@/lib/workouts/data/exercise-guide-index.json";

/**
 * Exercise photos and "how to" steps.
 *
 * Most photos come from free-exercise-db (github.com/yuhonas/free-exercise-db),
 * released into the public domain. A few drawings come from wger.de under
 * CC BY-SA 4.0; those guides carry a credit that must be shown with them.
 * Each guide has up to two images in public/exercises/<id>/{0,1}.webp
 * (start and end position), plus steps loaded only when the sheet opens.
 * Most guides also have a hand-picked YouTube video, played in the sheet
 * through YouTube's no-cookie player only after the user taps play.
 *
 * Matching is by exact name (after normalizing case, plurals, word order and
 * common abbreviations). Unknown names get no guide rather than a guess, so a
 * user never sees the wrong exercise.
 */

export interface ExerciseGuideMatch {
  id: string;
  /** The dataset's name for the exercise shown in the photos. */
  name: string;
  /** True when the photos show a close stand-in, not the exact exercise. */
  similar: boolean;
  /** The main muscle, in plain words. */
  muscle: string;
  /** Start and end position; a single image when only one exists. */
  photos: string[];
  /** Attribution to show with the images; absent for public-domain photos. */
  credit: ExerciseGuideCredit | null;
  /** A form video for the exercise, when one has been picked. */
  video: ExerciseVideo | null;
}

export interface ExerciseVideo {
  /** The 11-character YouTube video ID. */
  id: string;
  /** A YouTube Short (tall, 9:16) rather than a regular 16:9 video. */
  short: boolean;
}

export interface ExerciseGuideCredit {
  text: string;
  href: string;
  license: string;
  licenseHref: string;
}

export interface ExerciseGuideDetails {
  name: string;
  muscles: string[];
  secondary: string[];
  equipment: string | null;
  level: string;
  steps: string[];
}

/** Moves that get you warm, and stretches, are listed apart from strength work. */
export type ExerciseKind = "cardio" | "stretch";

interface IndexEntry {
  id: string;
  name: string;
  aliases: string[];
  similar: string[];
  /** The main muscle, in plain words. */
  muscle: string;
  /** Number of images; defaults to 2. */
  photos?: number;
  credit?: ExerciseGuideCredit;
  video?: string;
  videoShape?: "short";
  /** Normally done with no added weight, so no kg is asked for. */
  bodyweight?: true;
  /** Needs no equipment at all. */
  home?: true;
  kind?: ExerciseKind;
}

const ENTRIES = guideIndex as IndexEntry[];
export const EXERCISE_GUIDE_IDS: string[] = ENTRIES.map((e) => e.id);

/** Every exercise with its everyday name ("Bench Press") and the other names it goes by. */
export const EXERCISE_LIST: {
  id: string;
  name: string;
  aliases: string[];
  muscle: string;
  bodyweight: boolean;
  home: boolean;
  kind: ExerciseKind | null;
}[] = ENTRIES.map((e) => ({
  id: e.id,
  name: e.aliases[1] ?? e.name,
  aliases: e.aliases,
  muscle: e.muscle,
  bodyweight: Boolean(e.bodyweight),
  home: Boolean(e.home),
  kind: e.kind ?? null,
}));

const SWAPS: [RegExp, string][] = [
  [/&/g, " and "],
  [/['’]/g, ""],
  [/\bext\b\.?/g, "extension"],
  [/\bdb\b/g, "dumbbell"],
  [/\bkb\b/g, "kettlebell"],
  [/\bbb\b/g, "barbell"],
  // "push up", "push-ups" and a half-typed "push u" are all "pushup".
  [/\b(push|pull|sit|chin|step|muscle|tuck|v)[\s-]+u(?:ps?)?\b/g, "$1up"],
];

function singular(word: string): string {
  if (word.length <= 3 || word.endsWith("ss")) return word;
  if (word.endsWith("es") && /(sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

/** The words of a name in order, with case, plurals and abbreviations evened out. */
export function exerciseWords(name: string): string[] {
  let s = (name || "").toLowerCase();
  for (const [re, to] of SWAPS) s = s.replace(re, to);
  return s
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(singular);
}

/** A word-order-free key: "Bench Press (Barbell)" == "barbell bench press". */
export function normalizeExerciseName(name: string): string {
  return Array.from(new Set(exerciseWords(name))).sort().join(" ");
}

let lookup: Map<string, { entry: IndexEntry; similar: boolean }> | null = null;

function getLookup() {
  if (lookup) return lookup;
  lookup = new Map();
  for (const entry of ENTRIES) {
    for (const alias of entry.aliases) lookup.set(normalizeExerciseName(alias), { entry, similar: false });
    for (const alias of entry.similar) lookup.set(normalizeExerciseName(alias), { entry, similar: true });
  }
  return lookup;
}

export function findExerciseGuide(exerciseName: string): ExerciseGuideMatch | null {
  const key = normalizeExerciseName(exerciseName);
  if (!key) return null;
  const hit = getLookup().get(key);
  if (!hit) return null;
  const { entry, similar } = hit;
  return {
    id: entry.id,
    name: entry.name,
    similar,
    muscle: entry.muscle,
    photos: Array.from({ length: entry.photos ?? 2 }, (_, i) => `/exercises/${entry.id}/${i}.webp`),
    credit: entry.credit ?? null,
    video: entry.video ? { id: entry.video, short: entry.videoShape === "short" } : null,
  };
}

let detailsPromise: Promise<Record<string, ExerciseGuideDetails>> | null = null;

/** Steps and muscles; the data is split out so it loads only when needed. */
export async function loadExerciseGuideDetails(id: string): Promise<ExerciseGuideDetails | null> {
  detailsPromise ??= import("@/lib/workouts/data/exercise-guide-details.json").then(
    (m) => (m.default ?? m) as unknown as Record<string, ExerciseGuideDetails>,
  );
  try {
    const all = await detailsPromise;
    return Object.prototype.hasOwnProperty.call(all, id) ? all[id] : null;
  } catch {
    detailsPromise = null;
    return null;
  }
}

/** A YouTube search for the exercise. Only the exercise name is sent. */
export function exerciseVideoSearchUrl(exerciseName: string): string {
  const q = `${(exerciseName || "").trim()} exercise proper form`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

/** The player address. youtube-nocookie keeps YouTube from setting cookies until the video plays. */
export function exerciseVideoEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&playsinline=1&rel=0`;
}

/** The same video on YouTube itself, for when the player cannot load. */
export function exerciseVideoWatchUrl(video: ExerciseVideo): string {
  const id = encodeURIComponent(video.id);
  return video.short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}
