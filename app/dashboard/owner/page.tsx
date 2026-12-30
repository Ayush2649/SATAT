import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { notFound } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { isOwner } from "@/lib/owner/access";
import { loadOwnerReport } from "@/lib/owner/load";
import OwnerReportView from "@/components/owner/OwnerReportView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owner", robots: { index: false, follow: false } };

/** Usage numbers for the owner. Everyone else gets "not found", so the page gives nothing away. */
export default async function OwnerPage() {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!userId || !isOwner(session)) notFound();
  const now = Date.now();
  return <OwnerReportView report={await loadOwnerReport(userId, now)} now={now} />;
}
