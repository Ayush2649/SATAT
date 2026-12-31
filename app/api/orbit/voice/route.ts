import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { transcribe } from "@/lib/ai/transcribe";
import { checkAudio } from "@/lib/ai/uploadLimits";
import { aiLimitGuard } from "@/lib/ai/usageLimit";

export const runtime = "nodejs";
export const maxDuration = 30;

// POST /api/orbit/voice: speech to text for the Orbit chat. It logs nothing; the person checks the words, then sends them.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const audio = (await req.formData().catch(() => null))?.get("audio");
  if (!audio || typeof audio === "string") return NextResponse.json({ error: "No audio" }, { status: 400 });
  const problem = checkAudio(audio);
  if (problem) return NextResponse.json({ error: problem.error }, { status: problem.status });

  const limited = await aiLimitGuard(session, "voice");
  if (limited) return limited;

  try {
    const text = await transcribe(audio, "A message to a health coach, e.g. I had two rotis with dal and a bowl of curd, then three sets of squats. What should I train tomorrow?");
    return NextResponse.json({ text });
  } catch (err: any) {
    console.error("[orbit/voice] error:", err?.code, err?.message);
    return NextResponse.json({ error: "I couldn't hear that properly. Try again, or type it." }, { status: 500 });
  }
}
