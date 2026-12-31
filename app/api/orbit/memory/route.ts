import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { changeMemory, clearMemory, readMemory } from "@/lib/orbit/memoryStore";
import { ASK_FOR_MS } from "@/lib/orbit/promises";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, private" } });

async function signedInUser(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return session ? getUserKey(session) || null : null;
}

// GET /api/orbit/memory: what Orbit remembers about the signed-in user, and what they said they would do.
export async function GET() {
  const userId = await signedInUser();
  if (!userId) return json({ error: "Unauthorized" }, 401);
  try {
    const { items, promises } = await readMemory(userId);
    // One too old to ask about is gone, even if nothing has been saved since.
    return json({ items, promises: promises.filter((p) => Date.now() < p.askAt + ASK_FOR_MS) });
  } catch (err) {
    console.error("[orbit/memory] read failed:", (err as Error)?.message);
    return json({ error: "Couldn't load this. Try again." }, 500);
  }
}

// DELETE /api/orbit/memory { id } forgets one thing, { all: true } forgets everything.
export async function DELETE(req: NextRequest) {
  const userId = await signedInUser();
  if (!userId) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" && body.id.length <= 40 ? body.id : "";
  if (body?.all !== true && !id) return json({ error: "Nothing to forget" }, 400);
  try {
    if (body.all === true) await clearMemory(userId);
    else await changeMemory(userId, { remember: [], forget: [id] }, { add: [], drop: [id] });
    return json({ ok: true });
  } catch (err) {
    console.error("[orbit/memory] delete failed:", (err as Error)?.message);
    return json({ error: "Couldn't forget that. Try again." }, 500);
  }
}
