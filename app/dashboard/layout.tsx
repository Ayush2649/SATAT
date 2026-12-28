import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { readOnboardingComplete } from "@/lib/onboarding/serverStatus";
import Opening from "@/components/Opening";
import Navigation from "@/components/Navigation";
import ProductTour from "@/components/ui/LazyProductTour";
import UpgradePrompt from "@/components/ui/UpgradePrompt";
import AriaChatbot from "@/components/ui/AriaChatbot";
import NotificationScheduler from "@/components/NotificationScheduler";
import ReminderPrompt from "@/components/ReminderPrompt";
import ServerIdentity from "@/components/ServerIdentity";
import PageBackground from "@/components/ui/PageBackground";
import DashboardGate from "@/components/DashboardGate";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);

  if (!session || !userId) {
    redirect("/");
  }

  // session.user.onboarded is set only by the server (lib/auth.ts jwt callback).
  const isSessionOnboarded = (session?.user as any)?.onboarded === true;
  if (!isSessionOnboarded) {
    // Fail closed: if the profile cannot be read, send the user to onboarding,
    // which re-checks status and returns completed users to the dashboard.
    const complete = await readOnboardingComplete(userId);
    if (complete !== true) {
      redirect("/onboarding");
    }
  }
  return (
    <div className="min-h-[100dvh] h-[100dvh] flex flex-col relative overflow-hidden" style={{ background: "var(--surface-1)" }}>
      <Opening />
      <PageBackground />
      <ServerIdentity uid={userId} />
      <NotificationScheduler />
      <div className="flex flex-1 min-h-0 overflow-hidden relative z-10">
        <Navigation />
        <main className="app-shell-main">
          <div className="app-shell-content">
            <DashboardGate>
              {children}
            </DashboardGate>
          </div>
        </main>
      </div>
      <ProductTour />
      <UpgradePrompt />
      <ReminderPrompt />
      <AriaChatbot />
    </div>
  );
}
