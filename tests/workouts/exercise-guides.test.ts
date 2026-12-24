import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeExerciseName,
  findExerciseGuide,
  loadExerciseGuideDetails,
  exerciseVideoSearchUrl,
  exerciseVideoEmbedUrl,
  exerciseVideoWatchUrl,
  EXERCISE_GUIDE_IDS,
} from "@/lib/workouts/exerciseGuides";

// Every exercise name the built-in presets and onboarding plans can create.
const BUILT_IN = [
  "Ab Wheel Rollout", "Barbell Bench Press", "Barbell Bicep Curls", "Barbell Front Squat",
  "Barbell Romanian Deadlift", "Barbell Row", "Barbell Squat", "Bench Press", "Bicep Curls",
  "Bodyweight Box Squats", "Cable Bicep Curls", "Cable Face Pulls", "Cable Seated Row",
  "Cable Tricep Pushdown", "Calf Raises", "Chest Press Machine", "Dead Bug", "Deadlift",
  "Doorframe Rows", "Dumbbell Bench Press", "Dumbbell Bicep Curls", "Dumbbell Chest-Supported Row",
  "Dumbbell Flat Bench Press", "Dumbbell Floor Press", "Dumbbell Goblet Squat", "Dumbbell Hammer Curls",
  "Dumbbell Incline Bench Press", "Dumbbell Incline Press", "Dumbbell Lateral Raise", "Dumbbell Lunges",
  "Dumbbell Overhead Press", "Dumbbell Romanian Deadlift", "Dumbbell Seated Overhead Press",
  "Dumbbell Shrugs", "Dumbbell Single-Arm Row", "Dumbbell Split Squat", "Face Pulls", "Glute Bridges",
  "Hanging Knee Raises", "Incline DB Press", "Incline Dumbbell Press", "Incline Push-ups",
  "Knee Push-ups", "Lat Pulldown", "Lateral Raises", "Leg Extension Machine", "Leg Extensions",
  "Leg Press", "Lying Hamstring Curls", "Machine Shoulder Press", "Overhead Press",
  "Overhead Tricep Ext.", "Plank", "Pull-ups", "Reverse Lunges", "Romanian Deadlift",
  "Seated Cable Row", "Seated Calf Raise", "Seated Leg Curl Machine", "Side Plank", "Squat", "Squats",
  "Standing Calf Raises", "Step-ups", "Superman Back Extensions", "Towel Doorway Rows", "Tricep Dips",
  "Tricep Pushdown", "Bird Dog", "Pike Push-up Holds", "Wall Sit",
];
const STAND_INS = ["Doorframe Rows", "Towel Doorway Rows", "Knee Push-ups", "Hanging Knee Raises", "Bodyweight Box Squats", "Pike Push-up Holds"];

describe("exercise guides: name matching", () => {
  it("finds a guide for every built-in exercise", () => {
    const missing = BUILT_IN.filter((n) => !findExerciseGuide(n));
    expect(missing).toEqual([]);
  });

  it("returns null for unknown names", () => {
    for (const n of ["Zercher Carry Into Handstand", "", "   "]) {
      expect(findExerciseGuide(n)).toBeNull();
    }
  });

  it("marks close stand-ins as similar, and exact matches as not similar", () => {
    for (const n of STAND_INS) expect(findExerciseGuide(n)?.similar).toBe(true);
    expect(findExerciseGuide("Bench Press")?.similar).toBe(false);
    expect(findExerciseGuide("Push-ups")?.similar).toBe(false);
  });

  it("matches the same guide for the same exercise written differently", () => {
    const id = findExerciseGuide("Bench Press")!.id;
    for (const n of ["bench press", "BENCH PRESS", "Barbell Bench Press", "Bench Press (Barbell)", "  bench   press "]) {
      expect(findExerciseGuide(n)?.id).toBe(id);
    }
    expect(findExerciseGuide("incline db press")?.id).toBe(findExerciseGuide("Incline Dumbbell Press")!.id);
    expect(findExerciseGuide("Tricep pushdowns")?.id).toBe(findExerciseGuide("Triceps Pushdown")!.id);
    expect(findExerciseGuide("Farmers walk")?.id).toBe(findExerciseGuide("Farmer's Walk")!.id);
  });

  it("does not show a barbell photo for a dumbbell variant it does not know", () => {
    // Same movement, different equipment: no guess.
    expect(findExerciseGuide("Kettlebell Bench Press")).toBeNull();
  });

  it("normalizes plurals, DB and Ext. abbreviations", () => {
    expect(normalizeExerciseName("Overhead Tricep Ext.")).toBe(normalizeExerciseName("overhead triceps extension"));
    expect(normalizeExerciseName("DB Rows")).toBe(normalizeExerciseName("dumbbell row"));
  });

  it("never maps one written name to two different guides", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "lib/workouts/data/exercise-guide-index.json"), "utf8"),
    ) as { id: string; aliases: string[]; similar: string[] }[];
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const g of raw) {
      for (const a of [...g.aliases, ...g.similar]) {
        const key = normalizeExerciseName(a);
        const prev = owner.get(key);
        if (prev && prev !== g.id) clashes.push(`${a}: ${prev} vs ${g.id}`);
        owner.set(key, g.id);
      }
    }
    expect(clashes).toEqual([]);
  });
});

describe("exercise guides: media and details", () => {
  it("every image a guide points to exists on disk", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "lib/workouts/data/exercise-guide-index.json"), "utf8"),
    ) as { id: string; aliases: string[] }[];
    const missing: string[] = [];
    for (const g of raw) {
      const match = findExerciseGuide(g.aliases[0])!;
      if (g.id !== "wall-sit") expect(match.photos.length, g.id).toBeGreaterThanOrEqual(1);
      for (const url of match.photos) {
        const p = path.join(process.cwd(), "public", url);
        if (!fs.existsSync(p)) missing.push(p);
      }
    }
    expect(missing).toEqual([]);
  });

  it("wger drawings carry their CC BY-SA credit; public-domain photos do not", () => {
    for (const n of ["Bird Dog", "Pike Push-ups"]) {
      const credit = findExerciseGuide(n)!.credit;
      expect(credit?.license, n).toBe("CC BY-SA 4.0");
      expect(credit?.href, n).toMatch(/^https:\/\/wger\.de\//);
      expect(credit?.licenseHref, n).toBe("https://creativecommons.org/licenses/by-sa/4.0/");
    }
    expect(findExerciseGuide("Bench Press")!.credit).toBeNull();
    expect(findExerciseGuide("Bird Dog")!.photos).toEqual(["/exercises/bird-dog/0.webp"]);
  });

  it("returns photo URLs for the matched guide", () => {
    const g = findExerciseGuide("Plank")!;
    expect(g.photos).toEqual([`/exercises/${g.id}/0.webp`, `/exercises/${g.id}/1.webp`]);
  });

  it("loads steps and muscles for every guide", async () => {
    for (const id of EXERCISE_GUIDE_IDS) {
      const d = await loadExerciseGuideDetails(id);
      expect(d, id).not.toBeNull();
      expect(d!.steps.length, id).toBeGreaterThan(0);
      expect(d!.muscles.length, id).toBeGreaterThan(0);
    }
    expect(await loadExerciseGuideDetails("not-a-guide")).toBeNull();
  });

  it("builds a YouTube search link from the exercise name only", () => {
    const url = exerciseVideoSearchUrl("Romanian Deadlift");
    expect(url).toBe("https://www.youtube.com/results?search_query=Romanian%20Deadlift%20exercise%20proper%20form");
    expect(exerciseVideoSearchUrl("Curls & Press")).toContain("Curls%20%26%20Press");
  });
});

describe("exercise guides: videos", () => {
  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "lib/workouts/data/exercise-guide-index.json"), "utf8"),
  ) as { id: string; aliases: string[]; video?: string; videoShape?: string }[];

  it("has a video for every guide except the three with no link yet", () => {
    const without = raw.filter((g) => !g.video).map((g) => g.id).sort();
    expect(without).toEqual(["machine-shoulder-military-press", "mountain-climbers", "seated-cable-shoulder-press"]);
    for (const g of raw) if (g.video) expect(g.video, g.id).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(new Set(raw.filter((g) => g.video).map((g) => g.video)).size).toBe(97);
  });

  it("returns the video for a matched exercise, and marks Shorts as tall", () => {
    expect(findExerciseGuide("Bench Press")!.video).toEqual({ id: "ukDEXCXJxdM", short: false });
    expect(findExerciseGuide("Concentration Curls")!.video).toEqual({ id: "jDuVWULf_cM", short: true });
    expect(findExerciseGuide("Seated Leg Curl Machine")!.video?.short).toBe(true);
    expect(findExerciseGuide("Machine Shoulder Press")!.video).toBeNull();
  });

  it("Wall Sit has its video and steps but no photo", async () => {
    const g = findExerciseGuide("Wall Sit")!;
    expect(g.id).toBe("wall-sit");
    expect(g.photos).toEqual([]);
    expect(g.video?.id).toBe("aKBxiKs9n8A");
    expect((await loadExerciseGuideDetails("wall-sit"))!.steps.length).toBeGreaterThan(2);
  });

  it("embeds through YouTube's no-cookie player and links out to the same video", () => {
    expect(exerciseVideoEmbedUrl("ukDEXCXJxdM")).toBe(
      "https://www.youtube-nocookie.com/embed/ukDEXCXJxdM?autoplay=1&playsinline=1&rel=0",
    );
    expect(exerciseVideoWatchUrl({ id: "ukDEXCXJxdM", short: false })).toBe("https://www.youtube.com/watch?v=ukDEXCXJxdM");
    expect(exerciseVideoWatchUrl({ id: "jDuVWULf_cM", short: true })).toBe("https://www.youtube.com/shorts/jDuVWULf_cM");
  });
});

describe("exercise guides: wired into Train", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "components/workout/WorkoutPage.tsx"), "utf8");
  const thumb = fs.readFileSync(path.join(process.cwd(), "components/workout/ExerciseGuide.tsx"), "utf8");

  // The phone and desktop layouts draw the same card (components/workout/ExerciseCard.tsx).
  it("both layouts use the card with the guide thumbnail instead of a bare dumbbell tile", () => {
    expect(src.match(/exercises\.map\(renderExercise\)/g)?.length).toBe(2);
    expect(fs.readFileSync(path.join(process.cwd(), "components/workout/ExerciseCard.tsx"), "utf8")).toContain("<ExerciseThumb name={ex.name} />");
  });

  it("the thumbnail is a labelled button that opens the How to sheet", () => {
    expect(thumb).toMatch(/aria-label=\{`How to do \$\{name\}`\}/);
    expect(thumb).toContain("How to do it");
    expect(thumb).toContain("Watch a video");
    expect(thumb).toContain("guide.credit.licenseHref");
    expect(thumb).toContain('rel="noopener noreferrer"');
  });

  it("loads the YouTube player only after the user taps play", () => {
    expect(thumb).toContain("exerciseVideoEmbedUrl(");
    expect(thumb).toMatch(/\{playing && guide\?\.video \? \(/);
    expect(thumb).toContain('referrerPolicy="strict-origin-when-cross-origin"');
    expect(thumb).toContain("allowFullScreen");
    expect(thumb).toContain("Open on YouTube");
    expect(thumb).toContain("Play video");
  });

  it("respects reduced motion for the photo loop", () => {
    expect(thumb).toMatch(/prefers-reduced-motion|useReducedMotion/);
  });
});
