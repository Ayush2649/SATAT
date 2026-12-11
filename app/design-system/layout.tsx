import type { Metadata } from "next";

// Internal design reference: keep it out of search results.
export const metadata: Metadata = {
  title: "Design system (internal)",
  robots: { index: false, follow: false },
};

export default function DesignSystemLayout({ children }: { children: React.ReactNode }) {
  return children;
}
