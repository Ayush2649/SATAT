"use client";

import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/**
 * Runs something asked for by the link, e.g. /dashboard/tasks?action=new opens
 * the task editor. The action is removed from the address first and only then
 * run: a sheet adds its own history entry when it opens, and if the address
 * still held the action at that point, Back would land on it and open the
 * sheet again instead of leaving the page.
 */
export function useUrlAction<A extends string>(cleanPath: string, actions: readonly A[], run: (action: A) => void) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const runRef = useRef(run);
  runRef.current = run;
  const waiting = useRef<A | null>(null);
  const requested = searchParams?.get("action") ?? "";
  const action = actions.find((a) => a === requested) ?? null;

  useEffect(() => {
    if (action) {
      waiting.current = action;
      router.replace(cleanPath, { scroll: false });
      return;
    }
    const next = waiting.current;
    waiting.current = null;
    if (next) runRef.current(next);
  }, [action, cleanPath, router]);
}
