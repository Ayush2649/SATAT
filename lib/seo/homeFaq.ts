import { MONTHLY_LIMITS } from "@/lib/ai/planLimits";

/** Shown on the landing page and given to search engines word for word. */
export const HOME_FAQ: { q: string; a: string; /** Followed by the Pro price on the website. */ pro?: true }[] = [
  {
    q: "Is SATAT free?",
    a: `Yes. Logging meals, workouts and bodyweight by hand is free, with no limit. Free also gives you ${MONTHLY_LIMITS.free.scan} meal photo scans and ${MONTHLY_LIMITS.free.orbit} Orbit messages a month.`,
    pro: true,
  },
  {
    q: "Does it work with Indian food?",
    a: "Yes, it's built around it. SATAT knows portions like one roti, one katori of dal and one plate of biryani, and can read a thali with several dishes in one photo.",
  },
  {
    q: "How accurate is the calorie count from a photo?",
    a: "It's a good estimate, not a lab test. A photo can't show how much oil or ghee went in. You can change any dish or portion before you save it.",
  },
  {
    q: "Do I need to download an app?",
    a: "No. SATAT opens in your browser and you sign in with Google. You can add it to your home screen on iPhone or Android and it opens like any other app.",
  },
  {
    q: "What happens if I miss a day?",
    a: "Nothing dramatic. A rest day from the gym still counts towards your streak if you log a meal or finish a task. And if you've been away for weeks, your next workout starts a little easier.",
  },
  {
    q: "What does SATAT mean?",
    a: "सतत् (satat) is Sanskrit for continuous. The idea is to keep going in small ways, not to be perfect.",
  },
];
