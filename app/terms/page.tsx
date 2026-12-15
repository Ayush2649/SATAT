import type { Metadata } from "next";
import LegalPage from "@/components/legal/LegalPage";
import { TERMS_SECTIONS } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of Service · SATAT", description: "The terms for using SATAT, including that it isn't medical advice." };

export default function TermsPage() {
  return <LegalPage title="Terms of Service" sections={TERMS_SECTIONS} />;
}
