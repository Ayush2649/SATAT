import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Public pages can be searched. Everything signed-in or internal stays out.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/dashboard", "/onboarding", "/api"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
