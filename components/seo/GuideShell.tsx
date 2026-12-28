import React from "react";
import Link from "next/link";
import { PublicPageHeader } from "@/components/PublicPageNav";
import { absoluteUrl } from "@/lib/site";
import JsonLd from "./JsonLd";
import StartFree from "./StartFree";

export const MUTED = "text-[#57534E] dark:text-[#B5BDB8]";
export const LINE = "border-[#1C1917]/10 dark:border-white/10";
export const CARD = `rounded-3xl border ${LINE} bg-[#FCFBF9] dark:bg-[#141916]`;

export interface Crumb { name: string; path: string }

/** The frame around the public calorie and exercise pages: header, trail, invitation and footer. */
export default function GuideShell({ crumbs, invite, children }: {
  crumbs: Crumb[];
  invite: { title: string; text: string; label: string; to: string };
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-dvh bg-[#F6F3EC] text-[#1C1917] dark:bg-[#0A0D0B] dark:text-[#F4F1EA]">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: absoluteUrl(c.path) })),
        }}
      />
      <div className="mx-auto max-w-4xl px-5 py-8 sm:py-12">
        <PublicPageHeader />

        <nav aria-label="Breadcrumb" className={`mt-6 text-sm ${MUTED}`}>
          <ol className="flex flex-wrap items-center gap-x-2">
            {crumbs.map((c, i) => (
              <li key={c.path} className="inline-flex items-center gap-2">
                {i > 0 && <span aria-hidden="true">/</span>}
                {i < crumbs.length - 1
                  ? <Link href={c.path} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{c.name}</Link>
                  : <span aria-current="page" className="inline-flex min-h-11 items-center">{c.name}</span>}
              </li>
            ))}
          </ol>
        </nav>

        {children}

        <section className={`${CARD} mt-14 p-6 sm:p-8`}>
          <h2 className="font-serif text-2xl sm:text-3xl">{invite.title}</h2>
          <p className={`mt-2 max-w-xl text-[15px] leading-relaxed ${MUTED}`}>{invite.text}</p>
          <div className="mt-5"><StartFree to={invite.to} label={invite.label} /></div>
        </section>

        <nav aria-label="More" className={`mt-10 flex flex-wrap gap-x-6 border-t ${LINE} pt-4 text-sm font-semibold`}>
          {[["/calories", "Indian food calories"], ["/exercises", "Exercise guides"], ["/privacy", "Privacy"], ["/terms", "Terms"]].map(([href, name]) => (
            <Link key={href} href={href} className="inline-flex min-h-11 items-center whitespace-nowrap underline-offset-4 hover:underline">{name}</Link>
          ))}
          <Link href="/pricing" className="web-only inline-flex min-h-11 items-center whitespace-nowrap underline-offset-4 hover:underline">Pricing</Link>
        </nav>
      </div>
    </main>
  );
}
