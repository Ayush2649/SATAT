// lib/greetingName.ts
// The session (and so the name) can arrive a moment after Home's data. The first name
// is remembered per user on the device so the greeting does not appear without it.

type Store = Pick<Storage, "getItem" | "setItem">;
const KEY = "satat_first_name_v1:";

function defaultStore(): Store | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

export function greetingName(input: { status: "loading" | "authenticated" | "unauthenticated"; sessionName?: string | null; cached: string }): string {
  if (input.status === "loading") return input.cached;
  if (input.status !== "authenticated") return "";
  return input.sessionName?.trim().split(" ")[0] || "";
}

export function readCachedName(userId: string, store: Store | null = defaultStore()): string {
  try { return store?.getItem(KEY + userId) || ""; } catch { return ""; }
}

export function rememberName(userId: string, name: string, store: Store | null = defaultStore()): void {
  try { store?.setItem(KEY + userId, name); } catch { /* not remembered; the greeting just fills in later */ }
}
