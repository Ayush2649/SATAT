/**
 * Whether the user told us about a health condition. A yes/no only: which condition
 * is never stored. Anything missing or malformed counts as no.
 */
export function isHealthSensitive(profile: { safety?: { healthSensitivityMode?: unknown } | null } | null | undefined): boolean {
  return profile?.safety?.healthSensitivityMode === true;
}
