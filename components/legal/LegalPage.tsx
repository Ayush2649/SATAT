import Link from "next/link";
import { BackToAppLink, PublicPageHeader } from "@/components/PublicPageNav";
import { LEGAL_UPDATED, type LegalSection } from "@/lib/legal";

export default function LegalPage({ title, sections, updated = LEGAL_UPDATED }: { title: string; sections: LegalSection[]; updated?: string }) {
  return (
    <main className="min-h-dvh bg-[#F6F3EC] dark:bg-[#0A0D0B] text-[#1C1917] dark:text-[#F4F1EA]">
      <div className="mx-auto max-w-2xl px-5 py-10 sm:py-14">
        <PublicPageHeader />
        <h1 className="mt-6 font-serif text-3xl sm:text-4xl tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-[#57534E] dark:text-[#9CA39E]">Last updated {updated}</p>
        {sections.map(section => (
          <section key={section.heading} className="mt-8">
            <h2 className="text-lg font-bold">{section.heading}</h2>
            {section.body.map(line => (
              <p key={line} className="mt-2 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">{line}</p>
            ))}
          </section>
        ))}
        <nav aria-label="Legal" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#1C1917]/10 dark:border-white/10 pt-6 text-sm font-semibold">
          <Link href="/pricing" className="web-only min-h-11 inline-flex items-center underline underline-offset-4">Pricing</Link>
          <Link href="/privacy" className="min-h-11 inline-flex items-center underline underline-offset-4">Privacy Policy</Link>
          <Link href="/terms" className="min-h-11 inline-flex items-center underline underline-offset-4">Terms of Service</Link>
          <Link href="/refunds" className="web-only min-h-11 inline-flex items-center underline underline-offset-4">Refunds</Link>
          <Link href="/delete-account" className="min-h-11 inline-flex items-center underline underline-offset-4">Delete your account</Link>
          <Link href="/credits" className="min-h-11 inline-flex items-center underline underline-offset-4">Photo credits</Link>
          <BackToAppLink />
        </nav>
      </div>
    </main>
  );
}
