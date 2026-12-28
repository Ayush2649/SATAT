import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import LegalPage from "@/components/legal/LegalPage";
import { TERMS_SECTIONS, TERMS_UPDATED } from "@/lib/legal";

export const metadata: Metadata = pageMeta({
  title: "Terms of Service · SATAT",
  description: "The terms for using SATAT, including that it isn't medical advice.",
  path: "/terms",
});

export default function TermsPage() {
  return <LegalPage title="Terms of Service" sections={TERMS_SECTIONS} updated={TERMS_UPDATED} />;
}
