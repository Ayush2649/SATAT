import type { MetadataRoute } from "next";

// Public: the landing page. Everything signed-in or internal stays out of search.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/onboarding", "/api", "/design-system", "/design-preview"],
    },
  };
}
