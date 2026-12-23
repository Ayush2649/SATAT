import { PLAY_PACKAGE } from "@/lib/playApp";

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * Proves to Android that this site and the Google Play app belong together; without it the
 * app shows a browser address bar. The SHA-256 fingerprints are public, not secret. Add
 * Google's app signing key and your own upload key, separated by a comma or space.
 */
export function assetLinks(fingerprints: string | undefined) {
  const valid = (fingerprints ?? "").toUpperCase().split(/[\s,]+/).filter(f => FINGERPRINT.test(f));
  if (!valid.length) return [];
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: PLAY_PACKAGE, sha256_cert_fingerprints: Array.from(new Set(valid)) },
  }];
}
