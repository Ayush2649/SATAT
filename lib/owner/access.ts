import type { SessionLike } from "@/lib/auth/userKey";

/**
 * True only for accounts named in OWNER_ACCOUNTS (server env, comma separated
 * Google emails or user ids). Shut to everyone while it is unset.
 */
export function isOwner(session: SessionLike, env: Record<string, string | undefined> = process.env): boolean {
  const owners = (env.OWNER_ACCOUNTS ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!session || owners.length === 0) return false;
  const user = ((session as { user?: { id?: string | null; email?: string | null } | null }).user ?? session) as { id?: string | null; email?: string | null };
  return [user.id, user.email].some(v => !!v && owners.includes(v.toLowerCase()));
}
