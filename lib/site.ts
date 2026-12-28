import type { Metadata } from "next";

/**
 * The one public address of the site. Search engines are told this is the main copy, so the
 * vercel.app addresses don't compete with it. When the site moves to its own domain, set
 * NEXT_PUBLIC_SITE_URL in the deploy settings; nothing else needs to change.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://satat.runs-on.dev").replace(/\/+$/, "");

export const SITE_NAME = "SATAT";
export const SITE_TITLE = "SATAT: Indian Food Calorie Tracker, Workouts & Tasks";
export const SITE_DESCRIPTION =
  "Take a photo of your meal to count calories and protein, track workouts and plan your day in one app. Made for Indian food. Free to start.";

const SHARE_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "SATAT: meals, training and your day in one calm place",
};

/** Title, description, main address and share preview for a public page. */
export function pageMeta({ title, description, path, index = true }: {
  title: string;
  description: string;
  path: string;
  /** False keeps a page out of search results while its links are still followed. */
  index?: boolean;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: SITE_NAME, locale: "en_IN", type: "website", images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
    ...(index ? {} : { robots: { index: false, follow: true } }),
  };
}

export const absoluteUrl = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;
