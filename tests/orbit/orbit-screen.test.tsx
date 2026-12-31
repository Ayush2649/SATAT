import React from "react";
import fs from "fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/firestore", () => ({}));
import OrbitGot from "@/components/orbit/OrbitGot";
import OrbitStart from "@/components/orbit/OrbitStart";
import { gotCards } from "@/lib/orbit/gotCards";
import { dayStatus, orbitIdeas } from "@/lib/orbit/startScreen";
import { parseMutationIntents } from "@/lib/orbit/mutationEngine";

(globalThis as any).React = React;
const TODAY = "2026-12-31";
const act = (type: string, domain: any, details: any, status = "success") => ({ type, domain, details, status });
const meal = (name: string, date: string, hour: number, proteinG = 20, mealType?: string): any => ({
  id: `${name}-${date}-${hour}`, userId: "u", name, date, mealType, createdAt: new Date(`${date}T${String(hour).padStart(2, "0")}:00:00`).getTime(),
  macros: { calories: 400, proteinG, carbsG: 50, fatG: 10 },
});
const task = (id: string, over: any = {}): any => ({ id, title: id, status: "pending", createdAt: 1, ...over });

describe("cards for what Orbit saved", () => {
  it("shows a meal with its slot and its real numbers", () => {
    const macros = { calories: 412, proteinG: 18, carbsG: 60, fatG: 9 };
    const [card] = gotCards(act("UPSERT_MEAL", "meals", { name: "Lunch: 2 rotis, dal and curd", mealType: "lunch", date: TODAY, isNew: true, macros }), TODAY);
    expect(card).toEqual({ kind: "meal", title: "2 rotis, dal and curd", detail: "Lunch", macros, href: "/dashboard/diet", ok: true });
  });

  it("says when food joined a meal that was already there, and when the meal is from another day", () => {
    expect(gotCards(act("UPSERT_MEAL", "meals", { name: "Dal, rice", mealType: "dinner", date: "2026-12-30", isNew: false }), TODAY)[0].detail).toBe("Added to your dinner, yesterday");
  });

  it("gives a task its day and time", () => {
    const at = (dueDate: string) => gotCards(act("CREATE_TASK", "tasks", { title: "Call the bank", dueDate, scheduledTime: "17:00" }), TODAY)[0];
    expect(at(TODAY)).toMatchObject({ title: "Call the bank", href: "/dashboard/tasks" });
    expect(at(TODAY).detail).toMatch(/^Today, 5:00\s?pm$/i);
    expect(at("2027-01-01").detail).toMatch(/^Tomorrow, /);
    expect(at("2027-01-05").detail).toMatch(/^5 Jan, /);
  });

  it("describes sets and cardio in words", () => {
    const line = (d: any) => gotCards(act("ADD_EXERCISE", "workouts", { exerciseName: "X", ...d }), TODAY)[0].detail;
    const set = { reps: 10, weight: 40, unit: "kg" };
    expect(line({ sets: [set, set, set] })).toBe("3 sets of 10 at 40 kg");
    expect(line({ sets: [set, { ...set, reps: 8 }] })).toBe("2 sets");
    expect(line({ sets: [{ reps: 15, weight: 0 }] })).toBe("1 set of 15");
    expect(line({ sets: [{ reps: 1, durationSeconds: 60 }] })).toBe("1 set of 60 seconds");
    expect(line({ sets: [], cardio: { durationMinutes: 30, distanceKm: 5 } })).toBe("30 min, 5 km");
  });

  it("splits water and steps, and never shows steps that a watch already counts", () => {
    const both = { ritualType: "hydration_and_steps", amountMl: 500, currentTotalMl: 1500, steps: 4000, currentTotalSteps: 9000 };
    expect(gotCards(act("LOG_RITUAL", "rituals", both), TODAY).map((c) => [c.title, c.detail])).toEqual([["500 ml of water", "1.5 L today"], ["4,000 steps", "9,000 today"]]);
    expect(gotCards(act("LOG_RITUAL", "rituals", { ...both, stepsFromWatch: true }), TODAY)).toHaveLength(1);
  });

  it("marks what could not be saved, and shows nothing for a plain answer or an unknown change", () => {
    const cards = gotCards([act("UPSERT_MEAL", "meals", { error: "x" }, "failed"), act("COMPLETE_TASK", "tasks", { title: "Rent" })], TODAY);
    expect(cards.map((c) => [c.title, c.ok])).toEqual([["Your meal wasn’t saved", false], ["Rent", true]]);
    expect(gotCards(null, TODAY)).toEqual([]);
    expect(gotCards(act("SOMETHING_NEW", "tasks", {}), TODAY)).toEqual([]);
    const html = renderToStaticMarkup(<OrbitGot cards={cards} />);
    expect(html).toContain('aria-label="Not saved"');
    expect(html).toContain('href="/dashboard/diet"');
    expect(renderToStaticMarkup(<OrbitGot cards={[]} />)).toBe("");
  });

  it("trusts only what the server saved, not a change the model claims in its text", () => {
    expect(fs.readFileSync("app/api/aria/route.ts", "utf8")).not.toContain("= parsed.action_executed");
  });
});

describe("Orbit's start screen", () => {
  it("sums up the day from the log", () => {
    const day = { meals: [meal("Poha", TODAY, 9, 12), meal("Dal", TODAY, 13, 29), meal("Old", "2026-12-30", 13, 90)], sessions: [{ date: TODAY } as any], tasks: [task("a"), task("b", { dueDate: "2027-01-03" })] };
    expect(dayStatus(day, TODAY)).toBe("41 g protein in, workout done, 1 task left.");
    expect(dayStatus({ meals: [], sessions: [], tasks: [] }, TODAY)).toBe("No meals yet, no workout yet.");
  });

  it("leaves out what could not be read", () => {
    expect(dayStatus({ tasks: [task("a")] }, TODAY)).toBe("1 task left.");
    expect(dayStatus({}, TODAY)).toBeNull();
  });

  it("builds the three ideas from their own meals, tasks and goals", () => {
    const meals = ["2026-12-26", "2026-12-28", "2026-12-29"].map((d) => meal("Rajma + Rice + Curd", d, 13)).concat(meal("Poha", TODAY, 9, 15));
    const ideas = orbitIdeas({ meals, sessions: [], tasks: [task("a"), task("b"), task("c")], goals: { proteinG: 100 } as any }, TODAY, 13);
    expect(ideas.map((i) => i.prompt)).toEqual([
      "Rajma, rice and curd for lunch, and 2 glasses of water",
      "Which of my 3 tasks should I do first?",
      "What should I eat for lunch? I have 85 g of protein left.",
    ]);
  });

  it("has sensible ideas for someone new", () => {
    expect(orbitIdeas({}, TODAY, 20).map((i) => i.prompt)).toEqual(["2 rotis, dal and curd for dinner, and 2 glasses of water", "Help me plan tomorrow", "What should I eat for dinner?"]);
    expect(orbitIdeas({ sessions: [], tasks: [] }, TODAY, 8)[1].prompt).toBe("What should I train today?");
  });

  it("waits for sign-in before a question can be sent, but an example can be edited at once", () => {
    const html = renderToStaticMarkup(<OrbitStart userId={null} day={null} opening={null} disabled onAsk={() => {}} onFill={() => {}} />);
    expect(html).toContain("Tell me anything");
    expect((html.match(/ disabled=""/g) || []).length).toBe(2);
  });
});

describe("water said together with other things", () => {
  const read = (text: string) => parseMutationIntents(text, {}, text, TODAY).map((m: any) => [m.type, m.params?.amountMl ?? m.params?.mealName ?? m.params?.title]);

  it("is saved as water, not lost or counted as food", () => {
    expect(read("2 rotis, dal and curd for lunch, and 2 glasses of water")).toEqual([["UPSERT_MEAL", "2 rotis, dal, curd"], ["LOG_RITUAL", 500]]);
    expect(read("2 rotis and dal for lunch, a glass of water")).toEqual([["UPSERT_MEAL", "2 rotis, dal"], ["LOG_RITUAL", 250]]);
  });

  it("reads litres as litres", () => {
    expect(read("Drank 2 l water and walked 4000 steps")).toEqual([["LOG_RITUAL", 2000]]);
    expect(read("Drank 1.5 litres of water")).toEqual([["LOG_RITUAL", 1500]]);
    expect(read("Log 500ml of water")).toEqual([["LOG_RITUAL", 500]]);
  });

  it("does not log water from a reminder or a question", () => {
    for (const text of ["Remind me to drink 2 litres of water at 5 pm", "How much water should I drink?", "Add a task to drink 2 glasses of water"]) {
      expect(read(text).filter(([type]) => type === "LOG_RITUAL")).toEqual([]);
    }
  });

  it("is kept when the model's own format has no place for it", () => {
    expect(fs.readFileSync("app/api/aria/route.ts", "utf8")).toMatch(/\.\.\.structuredMutations, \.\.\.\(parsedMutations as ParsedMutation\[\]\)\.filter\(\(m\) => m\.type === "LOG_RITUAL"\)/);
  });
});
