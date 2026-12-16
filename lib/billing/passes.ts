/** What can be bought. Pure data: safe on the client. Prices come from lib/pricing. */
import { PRO_MONTHLY_INR, PRO_YEARLY_INR } from "@/lib/pricing";

export type PassId = "pro" | "pro-yearly";

export const PASSES: Record<PassId, { days: number; amountPaise: number; label: string }> = {
  pro: { days: 30, amountPaise: PRO_MONTHLY_INR * 100, label: "SATAT Pro, 30 days" },
  "pro-yearly": { days: 365, amountPaise: PRO_YEARLY_INR * 100, label: "SATAT Pro, 1 year" },
};

export const TRIAL_DAYS = 7;

export function isPassId(v: unknown): v is PassId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(PASSES, v);
}

/** "16 January 2027", in India time. */
export function formatUntil(ms: number): string {
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

/** What the app shows about an account's access. */
export interface ProStatus { plan: "free" | "pro"; proUntil: number | null; onTrial: boolean; trialAvailable: boolean }
