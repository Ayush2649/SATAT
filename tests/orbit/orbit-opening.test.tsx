import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import OrbitStart from "@/components/orbit/OrbitStart";
import { openingFor, tell, type OpeningInput, type Told } from "@/lib/orbit/coachOpening";
import { heardFacts } from "@/lib/orbit/heardFacts";
import { readMemoryChange } from "@/lib/orbit/memory";
import { daysBefore, noticePatterns, type PatternLog } from "@/lib/orbit/patterns";
import { momentIn, readPromises, type OrbitPromise } from "@/lib/orbit/promises";
import type { MealEntry, Task, WorkoutSession } from "@/types";

(globalThis as any).React = React;
const TODAY = "2026-12-31"; // a Thursday
const TZ = "Asia/Kolkata";
const ago = (n: number) => daysBefore(TODAY, n);
const trained = (...days: number[]) => days.map((d) => ({ date: ago(d), status: "completed", exercises: [] })) as unknown as WorkoutSession[];
const meal = (d: number, mealType: string, proteinG: number, more: object = {}) => ({ id: `${d}${mealType}`, date: ago(d), name: mealType, mealType, macros: { calories: 400, proteinG, carbsG: 1, fatG: 1 }, createdAt: 1, ...more }) as unknown as MealEntry;
const task = (over: object) => ({ id: "t1", title: "Call the bank", status: "pending", priority: "medium", ...over }) as unknown as Task;
const GOALS = { calories: 2000, proteinG: 120, carbsG: 200, fatG: 60 } as PatternLog["goals"];
const keys = (log: PatternLog, gentle = false) => noticePatterns(log, TODAY, gentle).map((n) => n.key);
const line = (log: PatternLog) => noticePatterns(log, TODAY, false)[0]?.line;

describe("noticing a missed training day", () => {
  // Fridays are 6, 13, 20 … days ago. Mondays 3, 10, 17 …
  const mondays = [3, 10, 17, 24, 31, 38, 45];
  it("says which day, how often, and offers one that is free", () => {
    const log = { sessions: trained(...mondays, 27, 34, 41, 48) };
    expect(line(log)).toBe("You’ve missed training three Fridays in a row. Shall we move it to Saturday?");
    expect(noticePatterns(log, TODAY, false)[0].replies.map((r) => r.label)).toEqual(["Move to Saturday", "Keep Friday"]);
  });
  it("needs two misses in a row and a real habit before them", () => {
    expect(keys({ sessions: trained(...mondays, 13, 20, 27, 34) })).toEqual([]);
    expect(keys({ sessions: trained(...mondays, 27, 48) })).toEqual([]);
  });
  it("says nothing when they moved the day themselves, or offers no day they already train", () => {
    expect(keys({ sessions: trained(...mondays, 5, 12, 19, 27, 34, 41, 48) }).filter((k) => k === "weekday-5")).toEqual([]);
    const saturdays = [5, 12, 19, 26, 33, 40, 47];
    expect(line({ sessions: trained(...mondays, ...saturdays, 27, 34, 41, 48) })).toContain("Sunday");
  });
  it("does not count today as missed", () => {
    expect(keys({ sessions: trained(...mondays, 7, 14, 21, 28) })).toEqual([]);
  });
});

describe("noticing the rest", () => {
  it("a long gap, only for someone who trains regularly", () => {
    expect(line({ sessions: trained(9, 11, 14, 16, 18, 21, 23, 25, 28, 30, 32, 35) })).toMatch(/^It’s been nine days since your last workout, and you usually train three times a week\./);
    expect(keys({ sessions: trained(9, 30) })).toEqual([]);
    expect(keys({ sessions: trained(40, 42, 44, 46, 48, 50, 52) })).toEqual([]);
  });
  it("a best week, and not for someone brand new", () => {
    expect(line({ sessions: trained(0, 2, 4, 5, 8, 11, 16, 23) })).toBe("Four workouts in seven days. That’s your best week in a month.");
    expect(keys({ sessions: trained(0, 2, 4, 5) })).toEqual([]);
  });
  const days = [1, 2, 3, 4, 5, 6];
  it("protein that falls short, with the weakest meal", () => {
    const meals = days.flatMap((d) => [meal(d, "breakfast", 8), meal(d, "lunch", 30), meal(d, "dinner", 35)]);
    expect(line({ meals, goals: GOALS })).toBe("Protein fell short on 6 of your last 6 logged days. Breakfast is the weak spot, at about 8 g.");
    expect(keys({ meals, goals: null })).toEqual([]);
    expect(keys({ meals: meals.map((m) => ({ ...m, hasIncompleteNutrition: true })), goals: GOALS })).toEqual([]);
    expect(keys({ meals: meals.slice(0, 9), goals: GOALS })).toEqual([]);
  });
  it("days with no breakfast, asked and not judged", () => {
    const meals = days.flatMap((d) => [meal(d, "lunch", 60), meal(d, "dinner", 60)]);
    expect(line({ meals, goals: GOALS })).toBe("No breakfast on 6 of your last 6 logged days. Do you skip it, or just not log it?");
  });
  it("a task that keeps waiting, the important one first", () => {
    const tasks = [task({ dueDate: ago(9) }), task({ id: "t2", title: "Renew passport", priority: "high", dueDate: ago(6) }), task({ id: "t3", dueDate: ago(2) }), task({ id: "t4", dueDate: ago(20), status: "completed" })];
    expect(line({ tasks })).toBe("“Renew passport” has been waiting 6 days. What’s stopping it?");
  });
  it("is quiet with no history or nothing it could read", () => {
    expect(keys({})).toEqual([]);
    expect(keys({ meals: [], sessions: [], tasks: [], goals: GOALS })).toEqual([]);
  });
  it("never brings up food numbers or missed training with someone who needs extra care", () => {
    const meals = days.flatMap((d) => [meal(d, "lunch", 8), meal(d, "dinner", 8)]);
    expect(keys({ meals, goals: GOALS, sessions: trained(9, 11, 14, 16, 18, 21, 23, 25, 28, 30) }, true)).toEqual([]);
  });
});

describe("what Orbit opens with", () => {
  const at = (time: string) => momentIn(TODAY, time, TZ);
  const promise = (said = "I'll train at 7"): OrbitPromise => ({ id: "p1", ...readPromises(said, [], at("10:00"), TZ).add[0] });
  const open = (over: Partial<OpeningInput> = {}, time = "20:15") =>
    openingFor({ log: { meals: [], sessions: [], tasks: [], goals: null }, promises: [], memories: [], told: {}, gentle: false, name: "Asha", now: at(time), today: TODAY, hour: Number(time.slice(0, 2)), ...over });

  it("asks at eight how seven went, before anything else", () => {
    expect(open({ promises: [promise()] }, "19:59")?.line).not.toContain("How did it go?");
    const said = open({ promises: [promise()], log: { tasks: [task({ dueDate: ago(9) })] } }, "20:00")!;
    expect(said.line).toBe("You said you’d train at 7 PM. How did it go?");
    expect(said.replies.map((r) => r.label)).toEqual(["I did it", "Not this time"]);
  });
  it("praises instead when the workout is in the log", () => {
    const sessions = [{ date: TODAY, status: "completed", createdAt: at("19:50") }] as unknown as WorkoutSession[];
    expect(open({ promises: [promise()], log: { sessions } })).toMatchObject({ line: "You said you’d train at 7 PM, and you did. That’s how it’s done.", replies: [] });
  });
  it("does not ask twice, or days later", () => {
    const told = tell({}, "promise-p1", TODAY, true);
    expect(open({ promises: [promise()], told })?.promiseId).toBeUndefined();
    expect(openingFor({ log: {}, promises: [promise()], memories: [], told: {}, gentle: false, name: "", now: at("20:00") + 40 * 3_600_000, today: "2027-01-02", hour: 12 })).toBeNull();
  });
  it("offers a plan for later today", () => {
    expect(open({ promises: [promise()] }, "12:00")?.line).toBe("You said you’d train at 7 PM. Want a plan for it?");
  });

  it("asks after something sore, a few days on, and not every day", () => {
    const knee = { id: "k", text: "Left knee hurts on squats", savedAt: at("10:00") - 4 * 86_400_000 };
    const said = open({ memories: [knee] })!;
    expect(said.line).toBe("How is your left knee today?");
    expect(said.replies[0].prompt).toBe("My left knee is fine now.");
    expect(open({ memories: [{ ...knee, savedAt: at("10:00") }] })?.key).toBeUndefined();
    expect(open({ memories: [knee], told: { "sore-k": { on: ago(2), answered: true } } })?.key).toBeUndefined();
    expect(open({ memories: [knee], told: { "sore-k": { on: ago(5), answered: true } } })?.key).toBe("sore-k");
    expect(open({ memories: [{ ...knee, text: "Trains at 7 pm" }] })?.key).toBeUndefined();
  });

  it("never mentions a training day they have moved", () => {
    const sessions = trained(3, 10, 17, 24, 31, 38, 45, 20, 27, 34, 41, 48);
    const said = open({ log: { sessions } })!;
    expect(said.key).toBe("weekday-5");
    // What the server keeps when they tap "Move to Saturday".
    const [fact] = heardFacts(said.replies[0].prompt);
    expect(fact.text).toBe("Trains on Saturdays, not Fridays");
    expect(open({ log: { sessions }, memories: [{ id: "m", text: fact.text, savedAt: 1 }] })?.key).toBeUndefined();
  });

  it("stops asking about a knee that is better, and does not save the same pain twice", () => {
    const known = [{ id: "k", text: "Left knee hurts on squats", savedAt: 1 }, { id: "s", text: "Shoulder injury", savedAt: 1 }];
    expect(readMemoryChange(null, "My left knee is fine now.", known)).toEqual({ remember: [], forget: ["k"] });
    expect(readMemoryChange(null, "My left knee still hurts. What should I avoid today?", known)).toEqual({ remember: [], forget: [] });
    for (const said of ["My knee is not fine now", "Is my knee fine now?", "I'll train when my knee is fine now"]) expect(readMemoryChange(null, said, known).forget, said).toEqual([]);
    expect(readMemoryChange(null, "I skip breakfast. Is that a problem?", []).remember).toEqual(["Skips breakfast"]);
  });

  it("brings up a pattern once, then lets it rest", () => {
    const log = { tasks: [task({ dueDate: ago(9) })] };
    const seen = (told: Told) => open({ log, told })?.key;
    expect(seen({})).toBe("task-t1");
    expect(seen({ "task-t1": { on: TODAY } })).toBe("task-t1");
    expect(seen({ "task-t1": { on: TODAY, answered: true } })).toBeUndefined();
    expect(seen({ "task-t1": { on: ago(1) } })).toBeUndefined();
    expect(seen({ "task-t1": { on: ago(4) } })).toBe("task-t1");
    expect(seen({ "task-t1": { on: ago(13), answered: true } })).toBeUndefined();
  });

  it("talks about today from the log, and never about what it could not read", () => {
    expect(open({ log: { meals: [], sessions: trained(1), tasks: [] } }, "08:00")?.line).toBe("Morning, Asha. You trained yesterday, so eat well today.");
    expect(open({}, "08:00")?.line).toBe("Morning, Asha. What’s the plan for today?");
    expect(open({ name: "" }, "08:00")?.line).toBe("Morning. What’s the plan for today?");
    expect(open({ log: { meals: [meal(0, "lunch", 40)], sessions: [], goals: GOALS } }, "17:00")?.line).toBe("80 g of protein to go, and dinner is still ahead.");
    expect(open({ log: { meals: [meal(0, "lunch", 40)], sessions: [], goals: GOALS }, gentle: true }, "17:00")).toBeNull();
    expect(open({ log: { meals: [meal(0, "lunch", 40)], sessions: trained(0) } }, "14:00")?.line).toBe("Workout done. That’s the hard part of the day.");
    expect(open({ log: { sessions: [] } }, "08:00")).toBeNull();
    expect(open({ log: { meals: [] } }, "17:00")).toBeNull();
    expect(open({}, "02:00")).toBeNull();
  });

  it("uses no long dashes and stays short", () => {
    const logs: PatternLog[] = [{ sessions: trained(9, 11, 14, 16, 18, 21, 23, 25, 28, 30, 32, 35) }, { tasks: [task({ title: "x".repeat(90), dueDate: ago(9) })] }];
    for (const log of logs) for (const n of noticePatterns(log, TODAY, false)) { expect(n.line).not.toContain("—"); expect(n.line.length).toBeLessThan(140); expect(n.replies.every((r) => r.label.length <= 22)).toBe(true); }
  });
});

describe("the start screen", () => {
  const draw = (opening: React.ComponentProps<typeof OrbitStart>["opening"], disabled = false) =>
    renderToStaticMarkup(<OrbitStart userId="u" day={null} opening={opening} disabled={disabled} onAsk={() => {}} onFill={() => {}} />);
  it("says Orbit's line with the answers, and keeps the three ideas", () => {
    const html = draw({ line: "How is your left knee today?", replies: [{ label: "Better now", prompt: "x" }] });
    expect(html).toContain("How is your left knee today?");
    expect(html).toContain("Better now");
    expect(html).not.toContain("Tell me anything");
    expect(html.match(/<li/g)).toHaveLength(3);
  });
  it("stays as it was when there is nothing to say", () => {
    const html = draw(null);
    expect(html).toContain("Tell me anything");
    expect(html).not.toContain("data-says");
  });
});
