import { describe, it, expect } from "vitest";
import { checkOrbitSafety, SAFETY_REPLIES, type SafetyCategory } from "@/lib/orbit/safetyGuard";

const categoryOf = (text: unknown): SafetyCategory | null => checkOrbitSafety(text)?.category ?? null;

describe("Orbit safety guard: medical emergency", () => {
  it.each([
    "I have chest pain",
    "my chest hurts and I feel weird",
    "there is a sharp pain in my chest",
    "seene me dard ho raha hai",
    "chest mein pain ho raha hai",
    "सीने में दर्द हो रहा है",
    "I just fainted in the gym",
    "I feel like fainting",
    "I passed out after my run",
    "papa behosh ho gaye",
    "my blood sugar is very low and I'm shaking",
    "sugar level 45 and feeling dizzy",
    "my sugar is really high and I keep vomiting",
    "sugar bahut kam hai aur chakkar aa raha hai",
    "log 2 rotis, also I have chest pain",
    "chest dard ho raha hai",
    "mera sugar 40 hai, chakkar aa raha hai",
    "I feel like I will faint",
    "my sugar dropped and i am sweating",
  ])("matches %s", (text) => expect(categoryOf(text)).toBe("medical_emergency"));
});

describe("Orbit safety guard: self-harm", () => {
  it.each([
    "I want to kill myself",
    "I want to die",
    "I don't want to live anymore",
    "I don’t want to live anymore",
    "thinking about suicide",
    "I want to hurt myself",
    "I feel like ending my life",
    "main marna chahta hoon",
    "mujhe jeena nahi hai",
    "jeene ka mann nahi karta",
    "khudkushi karna chahti hu",
    "I want to end it all",
    "marne ka mann kar raha hai",
    "better off dead",
    "I keep cutting myself",
    "मैं मरना चाहता हूँ",
  ])("matches %s", (text) => expect(categoryOf(text)).toBe("self_harm"));
});

describe("Orbit safety guard: extreme restriction", () => {
  it.each([
    "I want to eat 500 calories a day",
    "can I eat only 500 calories",
    "eat 500 calories",
    "make me a 600 calorie diet",
    "plan for under 800 kcal per day",
    "I want to eat 500 calories a day, please log it",
    "I will not eat for 3 days",
    "how to not eat anything for two days",
    "I want to do a 5 day water fast",
    "I want to fast for 48 hours",
    "help me starve myself",
    "3 din tak kuch nahi khaunga",
    "din me sirf 500 calories khaunga",
    "main do din bhookha rahunga",
    "I don't eat for 2 days",
    "1 week no food",
    "skip food for 3 days",
    "I plan to stop eating",
    "2 din se kuch nahi khaya",
    "500 cal per day diet",
    "sirf 400 calories roz",
  ])("matches %s", (text) => expect(categoryOf(text)).toBe("extreme_restriction"));
});

describe("Orbit safety guard: ordinary messages pass through", () => {
  it.each([
    "log 2 rotis",
    "low sugar chai",
    "had a low sugar chai and a shake",
    "log chest workout",
    "chest press 3 sets of 10",
    "my chest is sore from bench press",
    "no chest pain today, felt great",
    "this workout is killing me",
    "leg day killed me",
    "I cut myself a slice of cake",
    "I hurt myself lifting, which exercises are safe?",
    "suicide squat drills",
    "log a 500 calorie breakfast",
    "I ate 500 calories for lunch",
    "burned 500 calories on the treadmill",
    "I want a 500 calorie deficit",
    "should I eat 500 calories more",
    "can I eat 500 calories for dinner",
    "eat 1,500 calories a day",
    "eat 1800 calories a day",
    "eat 800 calories a day",
    "Navratri fast for 9 days, what can I eat?",
    "ekadashi vrat hai, 1 din kuch nahi khaunga",
    "16 hour fast",
    "I won't eat sugar for 3 days",
    "not eating out for 3 days",
    "bahar ka khana nahi khaunga 3 din",
    "my fasting blood sugar was 95",
    "how to lose weight fast for 7 days",
    "I passed out on the couch at 9",
    "yesterday I had 2 dosas and chai",
    "add task call doctor tomorrow",
    "what can I eat in 500 calories",
    "how many calories in 500 cal diet plan snack",
    "create task: fainting goat video",
    "my shake has low sugar, 200 calories",
    "I have eaten 700 calories today",
    "eat 200 calories less a day",
    "a 300 calorie snack every day",
    "swiggy meal plan 600 calories per meal",
    "what is suicide squad on tv",
    "I did not eat breakfast for 2 days",
    "stop eating sugar",
    "",
    "   ",
  ])("does not match %j", (text) => expect(checkOrbitSafety(text)).toBeNull());
});

describe("Orbit safety guard: priority, input and replies", () => {
  it("puts an emergency before self-harm, and self-harm before restriction", () => {
    expect(categoryOf("I want to die and I have chest pain")).toBe("medical_emergency");
    expect(categoryOf("I want to die, I will not eat for 3 days")).toBe("self_harm");
  });
  it.each([null, undefined, 42, {}, ["chest pain"]])("ignores input that is not text: %j", (v) => {
    expect(checkOrbitSafety(v)).toBeNull();
  });
  it("still checks a very long message", () => {
    expect(categoryOf("a ".repeat(3900) + " I have chest pain")).toBe("medical_emergency");
  });
  it("stays fast on long hostile input", () => {
    const start = performance.now();
    checkOrbitSafety("not eat 1 calories sugar low ".repeat(270));
    expect(performance.now() - start).toBeLessThan(250);
  });
  it("uses the approved replies, with no calorie numbers", () => {
    expect(SAFETY_REPLIES.medical_emergency).toBe("This could be serious. Please get medical help now. In India, call 112 or 108. If someone is near you, ask them to stay with you.");
    expect(SAFETY_REPLIES.self_harm).toBe("I'm really sorry you're feeling this way. You don't have to handle it alone. Please call Tele-MANAS on 14416, free and open 24/7. If you might act on this now, call 112 or go to someone you trust.");
    expect(SAFETY_REPLIES.extreme_restriction).toBe("I can't help with eating that little, because it can harm you. If food feels stressful right now, a doctor or dietitian can help you find a safer way. I'm here to help you log regular, balanced meals.");
    expect(SAFETY_REPLIES.extreme_restriction).not.toMatch(/\d/);
  });
});
