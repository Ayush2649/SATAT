import { NextResponse } from "next/server";
import { assetLinks } from "@/lib/assetLinks";

export const dynamic = "force-dynamic";

/** Set ANDROID_CERT_SHA256 in the deploy settings once Google Play shows the fingerprint. */
export function GET() {
  return NextResponse.json(assetLinks(process.env.ANDROID_CERT_SHA256));
}
