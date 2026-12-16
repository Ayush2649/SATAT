"use client";

import { useEffect } from "react";
import { setServerUid } from "@/lib/auth/serverIdentity";

/** Hands the user id the server already verified for this page to the sign-in sync. */
export default function ServerIdentity({ uid }: { uid: string }) {
  useEffect(() => {
    setServerUid(uid);
    return () => setServerUid(null);
  }, [uid]);
  return null;
}
