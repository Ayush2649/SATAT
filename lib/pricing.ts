import { MONTHLY_LIMITS, type AiFeature } from "@/lib/ai/planLimits";

export const PRO_MONTHLY_INR = 59;
/** 10 × monthly, so "2 months free" is literally true. */
export const PRO_YEARLY_INR = PRO_MONTHLY_INR * 10;

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export interface PricingPlan {
  id: "free" | "pro" | "pro-yearly";
  name: string;
  tagline: string;
  price: string;
  period: string;
  note?: string;
  strikePrice?: string;
  badge?: string;
  featured?: boolean;
}

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: "free",
    name: "Free",
    tagline: "For trying SATAT and logging by hand",
    price: inr(0),
    period: "forever",
    note: `${MONTHLY_LIMITS.free.scan} meal scans and ${MONTHLY_LIMITS.free.orbit} Orbit messages a month`,
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "For logging every day with AI",
    price: inr(PRO_MONTHLY_INR),
    period: "a month",
    note: "30 days of Pro. No auto-renewal",
    badge: "Most popular",
    featured: true,
  },
  {
    id: "pro-yearly",
    name: "Pro Yearly",
    tagline: "Everything in Pro, paid once a year",
    price: inr(PRO_YEARLY_INR),
    period: "a year",
    note: `${inr(Math.floor(PRO_YEARLY_INR / 12))} a month, billed yearly`,
    strikePrice: inr(PRO_MONTHLY_INR * 12),
    badge: "2 months free",
  },
];

export interface ComparisonRow {
  label: string;
  feature?: AiFeature;
  /** One value per plan, in PRICING_PLANS order. "yes" renders as a tick. */
  values: [string, string, string];
}
export interface ComparisonGroup {
  group: string;
  rows: ComparisonRow[];
}

const AI_ROWS: { feature: AiFeature; label: string }[] = [
  { feature: "scan", label: "Meal photo scans" },
  { feature: "orbit", label: "Orbit coach messages" },
  { feature: "voice", label: "Voice logs" },
  { feature: "estimate", label: "Meal estimates from text" },
  { feature: "summary", label: "Day and workout summaries" },
];

const all = (v: string): [string, string, string] => [v, v, v];

export const COMPARISON: ComparisonGroup[] = [
  {
    group: "Price",
    rows: [{ label: "You pay", values: [inr(0), `${inr(PRO_MONTHLY_INR)} a month`, `${inr(PRO_YEARLY_INR)} a year`] }],
  },
  {
    group: "Logging",
    rows: [
      { label: "Meals, by hand or barcode", values: all("Unlimited") },
      { label: "Workouts and cardio", values: all("Unlimited") },
      { label: "Bodyweight and progress", values: all("Unlimited") },
    ],
  },
  {
    group: "AI each month",
    rows: AI_ROWS.map(({ feature, label }) => ({
      label,
      feature,
      values: [String(MONTHLY_LIMITS.free[feature]), String(MONTHLY_LIMITS.pro[feature]), String(MONTHLY_LIMITS.pro[feature])],
    })),
  },
  {
    group: "Everything else",
    rows: [
      { label: "Download all your data", values: all("yes") },
      { label: "Delete your account any time", values: all("yes") },
      { label: "No ads or trackers", values: all("yes") },
    ],
  },
];

export const PRICING_FAQ: { q: string; a: string }[] = [
  {
    q: "When does my AI allowance reset?",
    a: "On the 1st of every month, at midnight India time. Unused scans and messages don't carry over.",
  },
  {
    q: "What happens when I reach a limit?",
    a: "Only that AI feature pauses until the reset. Logging meals, workouts and bodyweight by hand always works.",
  },
  {
    q: "Does Pro renew automatically?",
    a: "No. You pay once for 30 days or one year. When it ends you move to Free unless you buy again, and your data stays. Buying early adds the new time to what you have left.",
  },
  {
    q: "How does the free trial work?",
    a: "One tap gives you 7 days of Pro, once per account, with no payment details. Afterwards you choose a pass or stay on Free. If the Pro buttons say Pro is coming soon, payments aren't open yet and Free works fully in the meantime.",
  },
];
