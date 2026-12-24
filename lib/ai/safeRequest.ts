/**
 * Reads what a signed-in person sent to an AI route. Runs before their monthly
 * allowance is touched, so odd or oversized requests cost nobody anything.
 */
import { NextResponse } from "next/server";
import type { ZodType, ZodTypeDef } from "zod";

/** Shown instead of the real error, which can name internal files, keys or providers. The log keeps the detail. */
export const AI_FAILED = "Something went wrong on our side. Please try again in a moment.";

/** A dish or product description. Long enough for a full thali spelled out. */
export const MAX_DISH_CHARS = 500;

const refuse = (status: 400 | 413) =>
  ({ response: NextResponse.json({ error: status === 413 ? "That's too long. Please shorten it and try again." : "We couldn't read that request." }, { status }) });

export async function readAiRequest<T>(
  req: Request, schema: ZodType<T, ZodTypeDef, unknown>, maxChars: number,
): Promise<{ data: T; response?: undefined } | { data?: undefined; response: NextResponse }> {
  const raw = await req.text().catch(() => null);
  if (raw === null) return refuse(400);
  if (raw.length > maxChars) return refuse(413);
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return refuse(400); }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { data: parsed.data };
  return refuse(parsed.error.issues.some(i => i.code === "too_big") ? 413 : 400);
}
