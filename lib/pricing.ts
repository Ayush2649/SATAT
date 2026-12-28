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
    note: `${MONTHLY_LIMITS.free.scan} meal scans and ${MONTHLY_LIMITS.free.orbit} Orbit messages a month. A few ads`,
  },
  {
    id: "pro-yearly",
    name: "Pro Yearly",
    tagline: "Everything in Pro, paid once a year",
    price: inr(PRO_YEARLY_INR),
    period: "a year",
    note: `${inr(Math.floor(PRO_YEARLY_INR / 12))} a month, billed yearly. 2 months free`,
    strikePrice: inr(PRO_MONTHLY_INR * 12),
    badge: "Best value",
    featured: true,
  },
  {
    id: "pro",
    name: "Pro Monthly",
    tagline: "For logging every day with AI",
    price: inr(PRO_MONTHLY_INR),
    period: "a month",
    note: "30 days of Pro. No auto-renewal",
  },
];

/** Shown instead of prices in the Google Play app. Google allows naming the website, but not linking to it. */
export const PLAY_PRO_NOTE = "Pro isn't sold in this app. If you get it on the SATAT website, sign in here with the same Google account to use it.";

/** "Try Pro free for 7 days" is offered once per device when someone leaves /pricing without buying. */
export const TRIAL_OFFER_SEEN_KEY = "satat_trial_offer_v1";
/** PlanActions fires this after a purchase or trial, so the leave offer stands down. */
export const BILLING_CHANGED_EVENT = "satat:billing-changed";

export type OfferBilling = { signedIn: boolean; paymentsReady: boolean; trialAvailable?: boolean; plan?: "free" | "pro" };

export function shouldOfferTrial(b: OfferBilling | null, seen: boolean): boolean {
  return !!b && !seen && b.signedIn && b.paymentsReady && b.trialAvailable === true && b.plan !== "pro";
}

/** A click on this link takes the person off /pricing in this tab. */
export function leavesPricing(href: string, origin: string, target: string): boolean {
  if (target && target !== "_self") return false;
  if (href.startsWith("#")) return false;
  try {
    const url = new URL(href, origin + "/pricing");
    return url.origin === origin && url.pathname !== "/pricing";
  } catch {
    return false;
  }
}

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
    rows: [{ label: "You pay", values: [inr(0), `${inr(PRO_YEARLY_INR)} a year`, `${inr(PRO_MONTHLY_INR)} a month`] }],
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
      { label: "Ads", values: ["A few, not personalised", "None", "None"] },
      { label: "Your data is never sold", values: all("yes") },
    ],
  },
];

export const PRICING_FAQ: { q: string; a: string }[] = [
  {
    q: "Why does Free have ads?",
    a: "Running SATAT costs money, mostly for the AI. A few ads keep Free free. They show at natural breaks, like after you finish a workout, never while you're logging. They're not personalised to you, and we never sell your data. Pro has no ads.",
  },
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
    q: "Can I get a refund?",
    a: "No, payments for Pro are final. That's why the 7-day trial is free and needs no payment details. If you're charged twice by mistake, or you pay and Pro doesn't turn on, we'll put it right.",
  },
  {
    q: "How does the free trial work?",
    a: "One tap gives you 7 days of Pro, once per account, with no payment details. Afterwards you choose a pass or stay on Free. If the Pro buttons say Pro is coming soon, payments aren't open yet and Free works fully in the meantime.",
  },
];
