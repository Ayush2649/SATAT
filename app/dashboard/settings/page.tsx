import { Suspense } from "react";
import Link from "next/link";
import { getServerSession, type Session } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { isOwner } from "@/lib/owner/access";
import { PRELAUNCH_EXEMPT_USER_IDS } from "@/lib/onboarding/constants";
import NotificationSettings from "@/components/settings/NotificationSettings";
import HealthSyncSettings from "@/components/settings/HealthSyncSettings";
import OrbitMemorySettings from "@/components/settings/OrbitMemorySettings";
import OnboardingSetupSettings from "@/components/settings/OnboardingSetupSettings";
import AppearanceSettings from "@/components/settings/AppearanceSettings";
import AccountPrivacySettings from "@/components/settings/AccountPrivacySettings";
import ProfileAvatar from "@/components/settings/ProfileAvatar";
import PlanSettings from "@/components/settings/PlanSettings";
import PlanSettingsSkeleton from "@/components/settings/PlanSettingsSkeleton";
import { getPlanSummary } from "@/lib/ai/planSummaryServer";
import { Bell, BarChart3, Bookmark, ChevronRight, Watch, Sliders, Palette, Shield } from "lucide-react";
import { cardClass } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

/** On its own so the rest of Settings never waits for the plan and usage lookup. */
async function PlanSection({ session }: { session: Session | null }) {
  const planSummary = await getPlanSummary(session);
  return <PlanSettings summary={planSummary} access={planSummary.access} />;
}

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);

  const isDev = process.env.NODE_ENV === "development";
  const isExplicitAllowed = process.env.ALLOW_DEV_RESET === "true";
  const isExempt = userId ? PRELAUNCH_EXEMPT_USER_IDS.includes(userId) : false;
  const adminIds = process.env.ADMIN_USER_IDS
    ? process.env.ADMIN_USER_IDS.split(",").map((s) => s.trim())
    : [];
  const isAdmin = userId ? adminIds.includes(userId) : false;

  const isDevAuthorized = isDev || isExplicitAllowed || isExempt || isAdmin;

  return (
    <div className="w-full max-w-none space-y-6 py-1 animate-fade-in">
      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] dark:text-[#9CA39E]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F] dark:bg-[#34D399]" />
            YOUR PREFERENCES
          </div>
          <h1 className="page-title text-2xl sm:text-3xl font-serif tracking-tight text-[#1C1917] dark:text-[#F4F1EA] mt-0.5">
            Settings & Profile
          </h1>
          <p className="page-description text-xs mt-1 text-[#57534E] dark:text-[#9CA39E]">
            Your profile, reminders and daily preferences
          </p>
        </div>
      </div>

      {/* ── 12-Column Responsive Studio Bento Architecture ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start w-full">
        {/* ── LEFT 5 COLUMNS: Identity, Appearance, & Biometrics Setup ── */}
        <div className="lg:col-span-5 space-y-6">
          {/* Card 1: Profile Identity Card */}
          <div className={cn(cardClass({ size: "md" }), "p-5")}>
            <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] dark:text-[#9CA39E] mb-3">
              Account
            </h2>
            <div className="flex items-center gap-4">
              <ProfileAvatar image={session?.user?.image} name={session?.user?.name} />
              <div className="flex-1 min-w-0">
                <p className="text-base font-bold truncate text-[#1C1917] dark:text-[#F4F1EA]">
                  {session?.user?.name || "Your account"}
                </p>
                {session?.user?.email && (
                  <p className="text-xs truncate text-[#57534E] dark:text-[#9CA39E] mt-0.5">
                    {session.user.email}
                  </p>
                )}
                <p className="inline-flex items-center gap-1 mt-2 text-xs font-semibold text-[#6B645A] dark:text-[#9CA39E]">
                  <Shield className="w-3 h-3 text-[#2D6A4F] dark:text-[#34D399]" aria-hidden /> Signed in with Google
                </p>
              </div>
            </div>
          </div>

          {/* Shown to the owner only; the page checks again */}
          {isOwner(session) && (
            <Link href="/dashboard/owner" prefetch={false} className={cn(cardClass({ size: "md", interactive: true }), "flex min-h-11 items-center gap-3 p-5")}>
              <BarChart3 className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" aria-hidden />
              <span className="flex-1 text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA]">How SATAT is being used</span>
              <ChevronRight className="w-4 h-4 text-[#6B645A] dark:text-[#9CA39E]" aria-hidden />
            </Link>
          )}

          {/* Plan and this month's AI allowance */}
          <Suspense fallback={<PlanSettingsSkeleton />}>
            <PlanSection session={session} />
          </Suspense>

          {/* Card 2: Interface Appearance Card (3-column visual theme selector) */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 px-1">
              <Palette className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#9CA39E]">
                Appearance
              </h2>
            </div>
            <AppearanceSettings />
          </div>

          {/* Card 3: SATAT Setup & Biometrics Calibration Card with #E05A47 CTA */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 px-1">
              <Sliders className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#9CA39E]">
                Your personal setup
              </h2>
            </div>
            <OnboardingSetupSettings isDevAuthorized={isDevAuthorized} />
          </div>
        </div>

        {/* ── RIGHT 7 COLUMNS: Reminders, Connected Devices, & Privacy/SignOut ── */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 4: Notifications & Circadian Reminders Card */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 px-1">
              <Bell className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#9CA39E]">
                Reminders
              </h2>
            </div>
            <NotificationSettings />
          </div>

          {/* Card 5: Connected Devices & Health Sync Card */}
          <div id="health-sync" className="space-y-2 scroll-mt-24">
            <div className="flex items-center gap-2 px-1">
              <Watch className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#9CA39E]">
                Watch & health sync
              </h2>
            </div>
            <HealthSyncSettings />
          </div>

          {/* What Orbit remembers */}
          <div id="orbit-memory" className="space-y-2 scroll-mt-24">
            <div className="flex items-center gap-2 px-1">
              <Bookmark className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#57534E] dark:text-[#9CA39E]">
                What Orbit remembers
              </h2>
            </div>
            <OrbitMemorySettings />
          </div>

          {/* Card 6: Data Privacy & Sign Out Card */}
          <AccountPrivacySettings />
        </div>
      </div>
    </div>
  );
}
