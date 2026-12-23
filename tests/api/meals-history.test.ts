import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ session: vi.fn(), get: vi.fn(), where: vi.fn(), select: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: m.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/firebaseAdmin", () => {
  const q: any = { where: (...a: unknown[]) => { m.where(...a); return q; }, select: (...f: string[]) => { m.select(...f); return q; }, get: m.get };
  return { adminDb: { collection: () => q } };
});
import { GET } from "@/app/api/meals/history/route";
import { NextRequest } from "next/server";

const call = (qs = "") => GET(new NextRequest(`http://localhost/api/meals/history${qs}`));
const docs = (...list: any[]) => ({ docs: list.map((d, i) => ({ id: `m${i}`, data: () => d })) });

describe("GET /api/meals/history", () => {
  beforeEach(() => { vi.clearAllMocks(); m.session.mockResolvedValue({ user: { id: "u1" } }); m.get.mockResolvedValue(docs({ date: "2026-12-01" })); });

  it("needs a signed-in user", async () => {
    m.session.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(m.get).not.toHaveBeenCalled();
  });
  it("reads only the session's own meals, and never their photos", async () => {
    const body = await (await call("?since=2026-01-01&userId=u2")).json();
    expect(body).toEqual({ userId: "u1", meals: [{ id: "m0", date: "2026-12-01" }] });
    expect(m.where.mock.calls).toEqual([["userId", "==", "u1"], ["date", ">=", "2026-01-01"]]);
    expect(m.select.mock.calls[0]).toContain("macros");
    for (const heavy of ["photoUrl", "imageUrl", "scanReview"]) expect(m.select.mock.calls[0]).not.toContain(heavy);
  });
  it("rejects a bad date", async () => { expect((await call("?since=yesterday")).status).toBe(400); });
  it("without the date index, reads all and keeps the recent ones", async () => {
    m.get.mockRejectedValueOnce(Object.assign(new Error("index"), { code: 9 })).mockResolvedValueOnce(docs({ date: "2024-01-01" }, { date: "2026-12-01" }));
    expect((await (await call("?since=2026-01-01")).json()).meals).toHaveLength(1);
  });
  it("a database failure is an error, never an empty list", async () => {
    m.get.mockRejectedValue(new Error("down"));
    expect((await call()).status).toBe(500);
  });
});
