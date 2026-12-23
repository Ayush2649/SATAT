"use client";

import { usePathname } from "next/navigation";
import { FirebaseAuthGate, useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import {
  FuelPageSkeleton, PlanPageSkeleton, TodayPageSkeleton, TrainPageSkeleton,
} from "@/components/ui/PageSkeletons";

// These four open with what is saved on this device while the database sign-in is
// still running, and show their own skeleton when nothing is saved. Every other
// screen waits for the sign-in.
const OPENS_EARLY: Record<string, () => JSX.Element> = {
  "/dashboard": TodayPageSkeleton,
  "/dashboard/tasks": PlanPageSkeleton,
  "/dashboard/diet": FuelPageSkeleton,
  "/dashboard/workout": TrainPageSkeleton,
};

export default function DashboardGate({ children }: { children: React.ReactNode }) {
  const Skeleton = OPENS_EARLY[usePathname() ?? ""];
  const { knownUid, error, syncToken } = useFirebaseAuth();

  if (!Skeleton) return <FirebaseAuthGate>{children}</FirebaseAuthGate>;
  if (!knownUid) return <Skeleton />;
  return (
    <>
      {error && (
        <div role="alert" className="max-w-md lg:max-w-none mx-auto mb-4 flex items-center gap-3 rounded-2xl border border-[#E05A47]/25 bg-[#FDF2F0] dark:bg-[#2A1816] p-4">
          <p className="flex-1 min-w-0 text-sm text-[#1C1917] dark:text-[#F4F1EA]">
            Can&apos;t reach your data. Check your internet connection. Nothing you logged is lost.
          </p>
          <button
            type="button"
            onClick={() => void syncToken()}
            className="min-h-11 px-5 shrink-0 whitespace-nowrap rounded-full bg-[#2D6A4F] hover:bg-[#245740] text-white text-sm font-semibold transition-colors"
          >
            Try again
          </button>
        </div>
      )}
      {/* A different account never inherits the previous one's screen. */}
      <div key={knownUid} className="contents">{children}</div>
    </>
  );
}
