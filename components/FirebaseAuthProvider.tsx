"use client";

import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";
import { onAuthStateChanged, signInWithCustomToken, signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { createFirebaseSessionSync } from "@/lib/auth/firebase-session";
import { setOrbitContextOwner } from "@/lib/orbitContext";
import { getUserKey } from "@/lib/auth/userKey";
import { getServerUid, resolveIdentity, setServerUid, subscribeServerUid } from "@/lib/auth/serverIdentity";
import { setSigningIn } from "@/lib/auth/whenSignedIn";
import { clearSavedCopies, keepOnlyCopiesOf } from "@/lib/savedCopy";
import { Loader2 } from "lucide-react";

export type FirebaseAuthStatus = "idle" | "loading" | "authenticated" | "unauthenticated" | "error";

export interface FirebaseAuthContextType {
  firebaseUser: User | null;
  userId: string | null;
  /** Who is signed in according to our own server; known before the database sign-in finishes. */
  knownUid: string | null;
  status: FirebaseAuthStatus;
  isReady: boolean;
  error: string | null;
  syncToken: () => Promise<void>;
}

const defaultContext: FirebaseAuthContextType = {
  firebaseUser: null,
  userId: null,
  knownUid: null,
  status: "idle",
  isReady: false,
  error: null,
  syncToken: async () => {},
};

const FirebaseAuthContext = createContext<FirebaseAuthContextType>(defaultContext);

export function useFirebaseAuth(): FirebaseAuthContextType {
  return useContext(FirebaseAuthContext) ?? defaultContext;
}

export function FirebaseAuthProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status: sessionStatus } = useSession();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(() => {
    if (typeof window === "undefined") return null;
    return auth.currentUser;
  });
  const [status, setStatus] = useState<FirebaseAuthStatus>("loading");
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // On a dashboard page the server has already verified who this is, so the sync
  // can start without waiting for the client session check to say the same thing.
  const serverUid = useSyncExternalStore(subscribeServerUid, getServerUid, () => null);
  const sessionUid = sessionStatus === "authenticated" && session ? getUserKey(session) : null;
  const { expectedUid, phase } = resolveIdentity({ sessionStatus, sessionUid, serverUid });
  const syncRef = useRef<ReturnType<typeof createFirebaseSessionSync<User>> | null>(null);
  if (!syncRef.current) syncRef.current = createFirebaseSessionSync<User>({
    currentUser: () => auth.currentUser,
    // Capped: a browser store that never answers must not hold the app on the loading screen.
    ready: () => Promise.race([auth.authStateReady(), new Promise((resolve) => setTimeout(resolve, 5000))]),
    signOut: () => signOut(auth),
    signIn: async token => (await signInWithCustomToken(auth, token)).user,
    fetchToken: async signal => {
      const response = await fetch("/api/auth/firebase-token", { method: "POST", headers: { "Content-Type": "application/json" }, signal });
      if (response.status === 401) return null;
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Server responded with status ${response.status}`);
      }
      const { token } = await response.json();
      if (!token || typeof token !== "string") throw new Error("Server returned an invalid or empty token");
      return token;
    },
    publish: (nextStatus, user, message) => {
      setFirebaseUser(user); setStatus(nextStatus); setIsReady(nextStatus !== "loading"); setError(message || null);
    },
  });

  useEffect(() => onAuthStateChanged(auth, user => setFirebaseUser(user)), []);
  // The server hint only covers the first wait. Once the session check has answered it is retired.
  useEffect(() => { if (sessionStatus !== "loading") setServerUid(null); }, [sessionStatus]);
  useEffect(() => {
    setOrbitContextOwner(expectedUid);
    if (phase === "loading") {
      syncRef.current!.cancel(); setIsReady(false); setStatus("loading");
      return;
    }
    if (phase === "authenticated" && !expectedUid) {
      syncRef.current!.cancel(); setFirebaseUser(null); setStatus("error"); setError("No user identity found in session"); setIsReady(true);
      return;
    }
    void syncRef.current!.sync(expectedUid);
    return () => syncRef.current!.cancel();
  }, [expectedUid, phase]);

  // Changes made before the database sign-in settles wait for it.
  useEffect(() => {
    setSigningIn(!!expectedUid && !isReady);
    return () => setSigningIn(false);
  }, [expectedUid, isReady]);
  // Saved copies belong to one account: dropped on sign-out and when another signs in.
  useEffect(() => {
    if (expectedUid) keepOnlyCopiesOf(expectedUid);
    else if (phase === "unauthenticated") clearSavedCopies();
  }, [expectedUid, phase]);

  const syncToken = useCallback(async () => {
    if (expectedUid) await syncRef.current!.sync(expectedUid);
  }, [expectedUid]);
  // Never expose a previous SDK identity while the NextAuth account changes.
  const visibleUser = expectedUid && firebaseUser?.uid === expectedUid ? firebaseUser : null;

  return (
    <FirebaseAuthContext.Provider
      value={{
        firebaseUser: visibleUser,
        userId: visibleUser?.uid ?? null,
        knownUid: expectedUid,
        status,
        isReady,
        error,
        syncToken,
      }}
    >
      {children}
    </FirebaseAuthContext.Provider>
  );
}

/**
 * Gate that delays rendering children until Firebase Authentication is confirmed ready.
 * Prevents premature Firestore calls before request.auth is established.
 */
export function FirebaseAuthGate({
  children,
  fallback,
}: {
  children?: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const { isReady, firebaseUser, status, error, syncToken } = useFirebaseAuth();

  if (error) {
    return (
      <div className="min-h-[50svh] flex flex-col items-center justify-center gap-4 text-center px-4">
        <div className="rounded-full bg-red-100 dark:bg-red-950/50 p-3 text-red-600 dark:text-red-400">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <div>
          <h2 className="font-semibold text-lg text-[var(--text-primary)]">Can&apos;t reach your data</h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-sm mt-1">
            Check your internet connection and try again. Nothing you logged is lost.
          </p>
          {process.env.NODE_ENV !== "production" && error.includes("configuration-not-found") && (
            <p className="text-xs text-[var(--text-muted)] max-w-sm mt-2">
              Dev note: Firebase Authentication isn&apos;t enabled for this project (Firebase Console → Build → Authentication).
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => syncToken()}
          className="min-h-11 px-6 bg-[#2D6A4F] hover:bg-[#245740] text-white rounded-full text-sm font-semibold transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!isReady || !firebaseUser || status !== "authenticated") {
    if (fallback) return <>{fallback}</>;
    return (
      <div className="min-h-[50svh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 text-[#3E7563] animate-spin" />
        <p className="text-sm text-[var(--text-secondary)] font-medium" role="status">
          Connecting securely...
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
