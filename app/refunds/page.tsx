import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import LegalPage from "@/components/legal/LegalPage";
import { REFUND_SECTIONS, TERMS_UPDATED } from "@/lib/legal";

export const metadata: Metadata = pageMeta({
  title: "Refund and Cancellation Policy · SATAT",
  description: "Pro payments are final. How the free trial works, why there is nothing to cancel, and what happens if a payment goes wrong.",
  path: "/refunds",
});

export default function RefundsPage() {
  return <LegalPage title="Refund and Cancellation Policy" sections={REFUND_SECTIONS} updated={TERMS_UPDATED} />;
}
