import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import LegalPage from "@/components/legal/LegalPage";
import { PRIVACY_SECTIONS } from "@/lib/legal";

export const metadata: Metadata = pageMeta({
  title: "Privacy Policy · SATAT",
  description: "What SATAT stores, which AI services see your content, and how to download or delete your data.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return <LegalPage title="Privacy Policy" sections={PRIVACY_SECTIONS} />;
}
