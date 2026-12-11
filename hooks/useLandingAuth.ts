"use client";

import { useSession, signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

// Shared across every CTA on the page, so a double tap (or two buttons) can't
// start two Google sign-ins.
let signInInFlight = false;

/**
 * Unified authentication and CTA handler for the SATAT landing page.
 * Prevents black-screen redirect loops by never routing unauthenticated
 * visitors to protected /onboarding or /dashboard routes directly.
 * Instead, directly triggers Google OAuth, routing to targetPath once authenticated.
 */
export function useLandingAuth() {
  const { data: session, status } = useSession();
  
  let router: ReturnType<typeof useRouter> | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    router = useRouter();
  } catch {
    router = null;
  }

  const [busy, setBusy] = useState(false);

  const handleStartOrSignIn = useCallback(
    async (targetPath: string = "/dashboard") => {
      if (session?.user) {
        if (router) {
          router.push(targetPath);
        } else if (typeof window !== "undefined") {
          window.location.href = targetPath;
        }
        return;
      }
      if (signInInFlight) return;
      signInInFlight = true;
      setBusy(true);
      try {
        await signIn("google", { callbackUrl: targetPath });
      } finally {
        // signIn normally navigates away; if it returns (e.g. popup closed or
        // network error) let the user try again.
        signInInFlight = false;
        setBusy(false);
      }
    },
    [session, router]
  );

  return {
    session,
    isAuthenticated: Boolean(session?.user),
    isLoading: status === "loading",
    busy,
    handleStartOrSignIn,
  };
}
