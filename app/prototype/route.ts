import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The clickable redesign prototype (sample data only), for the team to look at on test deployments.
 * The live site answers 404. Read once while building, so nothing runs per visit.
 */
export const dynamic = "force-static";

export async function GET() {
  if (process.env.VERCEL_ENV === "production") return new Response("Not found", { status: 404 });
  const html = await readFile(path.join(process.cwd(), "prototype", "satat-redesign.html"), "utf8");
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
  });
}
