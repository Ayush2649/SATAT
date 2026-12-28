import React from "react";
import type { Metadata } from "next";
import MobileLandingPage from "@/components/landing/mobile/MobileLandingPage";
import DesktopLandingPage from "@/components/landing/DesktopLandingPage";
import JsonLd from "@/components/seo/JsonLd";
import { PRO_MONTHLY_INR } from "@/lib/pricing";
import { HOME_FAQ } from "@/lib/seo/homeFaq";
import { pageMeta, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";

export const metadata: Metadata = pageMeta({ title: SITE_TITLE, description: SITE_DESCRIPTION, path: "/" });

const ORG = `${SITE_URL}/#organization`;
const FACTS = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": ORG, name: SITE_NAME, alternateName: "सतत्", url: SITE_URL, logo: `${SITE_URL}/satat-icon-512.png` },
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: SITE_URL, inLanguage: "en-IN", publisher: { "@id": ORG } },
    {
      "@type": "WebApplication",
      name: SITE_NAME,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      applicationCategory: "HealthApplication",
      operatingSystem: "Any (web browser)",
      publisher: { "@id": ORG },
      offers: [
        { "@type": "Offer", name: "Free", price: "0", priceCurrency: "INR" },
        { "@type": "Offer", name: "Pro, 30 days", price: String(PRO_MONTHLY_INR), priceCurrency: "INR", url: `${SITE_URL}/pricing` },
      ],
    },
    { "@type": "FAQPage", mainEntity: HOME_FAQ.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) },
  ],
};

export default function ProductionLandingPage() {
  return (
    <main className="min-h-[100svh] bg-[#F6F3EC] dark:bg-[#0A0D0B] text-[#1C1917] dark:text-[#F4F1EA] selection:bg-[#C94A38]/15 selection:text-[#B8432F] overflow-x-clip transition-colors">
      <JsonLd data={FACTS} />
      {/* Phone Resolution (< 768px) */}
      <div className="block md:hidden">
        <MobileLandingPage />
      </div>

      {/* Tablet & Desktop Resolution (>= 768px) */}
      <div className="hidden md:block">
        <DesktopLandingPage />
      </div>
    </main>
  );
}
