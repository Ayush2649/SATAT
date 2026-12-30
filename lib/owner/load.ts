/** Reads the Owner page's numbers. Server only; check isOwner() before calling. */
import type { Query } from "firebase-admin/firestore";
import admin, { adminDb } from "@/lib/firebaseAdmin";
import { usageDay, type UsageRecord } from "@/lib/ai/usageLimit";
import type { BillingRecord } from "@/lib/billing/core";
import { buildOwnerReport, CHART_DAYS, type OwnerInput } from "@/lib/owner/report";

const DAY_MS = 24 * 60 * 60 * 1000;
const time = (value: string | null | undefined) => (value ? Date.parse(value) || 0 : 0);

async function listAccounts(): Promise<OwnerInput["users"]> {
  const users: OwnerInput["users"] = [];
  let page: string | undefined;
  do {
    const res = await admin.auth().listUsers(1000, page);
    for (const { uid, metadata } of res.users) {
      const joinedAt = time(metadata.creationTime);
      // People stay signed in, so the last sign-in alone would look far too old.
      // Firebase renews an open app's session hourly, and that is what this reads.
      const openedAt = Math.max(joinedAt, time(metadata.lastSignInTime), time(metadata.lastRefreshTime));
      users.push({ id: uid, joinedAt, openedAt });
    }
    page = res.pageToken;
  } while (page);
  return users;
}

/** Counted inside the database: no meal or workout is ever downloaded. */
const count = async (query: Query) => (await query.count().get()).data().count;
const logged = (name: "meals" | "workouts", field: "date" | "userId", value: string) =>
  adminDb.collection(name).where(field, "==", value);

export async function loadOwnerReport(ownerId: string, now = Date.now()) {
  const dates = Array.from({ length: CHART_DAYS }, (_, i) => usageDay(now - (CHART_DAYS - 1 - i) * DAY_MS));
  const onDay = async (name: "meals" | "workouts", date: string) => {
    const everyone = logged(name, "date", date);
    const [all, mine] = await Promise.all([count(everyone), count(everyone.where("userId", "==", ownerId))]);
    return Math.max(0, all - mine);
  };

  // Reads every profile, usage and billing record on each visit. Fine up to a few
  // thousand users; past that, save a daily total instead.
  const [users, profileDocs, usageDocs, billingDocs, daily] = await Promise.all([
    listAccounts(),
    adminDb.collection("userProfiles").select("completedAt", "baseline.heardFrom").get(),
    adminDb.collection("aiUsage").get(),
    adminDb.collection("billing").get(),
    Promise.all(dates.map(async date => {
      const [meals, workouts] = await Promise.all([onDay("meals", date), onDay("workouts", date)]);
      return { date, meals, workouts };
    })),
  ]);

  const report = buildOwnerReport({
    ownerId,
    users,
    profiles: Object.fromEntries(profileDocs.docs.map(d => [d.id, { completedAt: d.get("completedAt"), heardFrom: d.get("baseline.heardFrom") }])),
    usage: Object.fromEntries(usageDocs.docs.map(d => [decodeURIComponent(d.id), d.data() as UsageRecord])),
    billing: Object.fromEntries(billingDocs.docs.map(d => [d.id, d.data() as BillingRecord])),
  }, now);

  const rows = await Promise.all(report.rows.map(async row => {
    const [meals, workouts] = await Promise.all([count(logged("meals", "userId", row.id)), count(logged("workouts", "userId", row.id))]);
    return { ...row, meals, workouts };
  }));
  return { ...report, rows, daily };
}

export type OwnerReport = Awaited<ReturnType<typeof loadOwnerReport>>;
