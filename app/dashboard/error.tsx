"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/ui/ErrorScreen";

// Inside the dashboard layout, so the navigation stays usable after a crash.
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorScreen
      title="This screen couldn't load"
      message="Something went wrong on our side. Your saved data is safe. Try again, or use the menu to go elsewhere."
      onRetry={reset}
    />
  );
}
