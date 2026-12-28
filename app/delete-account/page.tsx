import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import Link from "next/link";
import { BackToAppLink, PublicPageHeader } from "@/components/PublicPageNav";
import DeleteAccountAction from "@/components/legal/DeleteAccountAction";
import { SUPPORT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = pageMeta({
  path: "/delete-account",
  title: "Delete your account · SATAT",
  description: "Delete your SATAT account and its data from any browser. You don't need the app installed.",
});

const text = "mt-2 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]";
const link = "min-h-11 inline-flex items-center underline underline-offset-4";

/** Google Play asks for this address: a public page where anyone can delete their account. */
export default function DeleteAccountPage() {
  return (
    <main className="min-h-dvh bg-[#F6F3EC] dark:bg-[#0A0D0B] text-[#1C1917] dark:text-[#F4F1EA]">
      <div className="mx-auto max-w-2xl px-5 py-10 sm:py-14">
        <PublicPageHeader />
        <h1 className="mt-6 font-serif text-3xl sm:text-4xl tracking-tight">Delete your SATAT account</h1>
        <p className={text}>You can do this here in any browser. You don&apos;t need the app installed.</p>

        <section className="mt-8">
          <h2 className="text-lg font-bold">How to delete it</h2>
          <ol className={`${text} list-decimal space-y-1 pl-5`}>
            <li>Sign in with the Google account you use for SATAT.</li>
            <li>Tap Delete my account.</li>
            <li>Type DELETE to confirm. Your data is removed straight away.</li>
          </ol>
          <DeleteAccountAction />
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-bold">What gets deleted</h2>
          <p className={text}>
            Your profile, goals, meals, workouts, body weight, water and daily notes, tasks, projects, health sync data,
            reminders, plan and payment records in SATAT, and your sign-in record. This can&apos;t be undone.
          </p>
          <p className={text}>Any Pro time you have left ends too and isn&apos;t refunded. Your Google account itself isn&apos;t affected.</p>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-bold">What isn&apos;t</h2>
          <p className={text}>
            If you used the free trial, bought Pro, or used AI features this month, we keep one small record so the trial and AI
            limits can&apos;t be reset by rejoining: a scrambled ID, whether you can still have the trial, and this month&apos;s AI
            request count. It doesn&apos;t hold your name, email or anything you logged.
          </p>
          <p className={text}>If you paid for Pro, Razorpay keeps its own record of that payment under its own policy. SATAT can&apos;t delete it.</p>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-bold">Want a copy first?</h2>
          <p className={text}>In SATAT, go to Settings → Data &amp; privacy → Download my data before you delete.</p>
          {SUPPORT_EMAIL && <p className={text}>Can&apos;t sign in? Email {SUPPORT_EMAIL} from the address on your account.</p>}
        </section>

        <nav aria-label="Legal" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#1C1917]/10 dark:border-white/10 pt-6 text-sm font-semibold">
          <Link href="/privacy" className={link}>Privacy Policy</Link>
          <Link href="/terms" className={link}>Terms of Service</Link>
          <BackToAppLink />
        </nav>
      </div>
    </main>
  );
}
