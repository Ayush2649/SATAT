import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { fakeDb, type Store } from "./fakeFirestore";

const state = vi.hoisted(() => ({ store: {} as any, deleteUser: undefined as any }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/firebaseAdmin", async () => {
  const { fakeDb } = await import("./fakeFirestore");
  return { adminDb: new Proxy({}, { get: (_t, k) => (fakeDb(state.store) as any)[k] }), default: { auth: () => ({ deleteUser: (uid: string) => state.deleteUser(uid) }) } };
});

import * as nextAuth from "next-auth";
import { GET as exportData } from "@/app/api/account/export/route";
import { POST as deleteAccount } from "@/app/api/account/delete/route";

const session = (id: string | null) => vi.mocked(nextAuth.getServerSession).mockResolvedValue(id ? { user: { id } } as any : null);
const del = (body: unknown) => deleteAccount(new NextRequest("http://x/api/account/delete", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
  state.store = { meals: { m1: { userId: "u1", calories: 300 }, m2: { userId: "u2" } }, userProfiles: { u1: { name: "A" } } } as Store;
  state.deleteUser = vi.fn().mockResolvedValue(undefined);
});

describe("GET /api/account/export", () => {
  it("needs a session", async () => { session(null); expect((await exportData(new NextRequest("http://x"))).status).toBe(401); });
  it("downloads only the signed-in user's data as a JSON file", async () => {
    session("u1");
    const res = await exportData(new NextRequest("http://x"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="satat-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const body = await res.json();
    expect(body.collections.meals).toEqual([{ id: "m1", userId: "u1", calories: 300 }]);
  });
});

describe("POST /api/account/delete", () => {
  it("needs a session and the typed confirmation", async () => {
    session(null); expect((await del({ confirm: "DELETE" })).status).toBe(401);
    session("u1"); expect((await del({ confirm: "delete me" })).status).toBe(400);
    expect(state.store.meals.m1).toBeDefined();
  });
  it("deletes the user's data and sign-in record, nobody else's", async () => {
    session("u1");
    const res = await del({ confirm: "DELETE" });
    expect(res.status).toBe(200);
    expect(state.store.meals.m1).toBeUndefined();
    expect(state.store.meals.m2).toBeDefined();
    expect(state.store.userProfiles.u1).toBeUndefined();
    expect(state.deleteUser).toHaveBeenCalledWith("u1");
  });
  it("still succeeds when the Firebase sign-in record never existed", async () => {
    session("u1");
    state.deleteUser = vi.fn().mockRejectedValue(Object.assign(new Error("no user"), { code: "auth/user-not-found" }));
    expect((await del({ confirm: "DELETE" })).status).toBe(200);
  });
  it("reports failure instead of claiming success if data deletion breaks", async () => {
    session("u1");
    state.deleteUser = vi.fn().mockRejectedValue(Object.assign(new Error("boom"), { code: "auth/internal-error" }));
    const res = await del({ confirm: "DELETE" });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/couldn't finish deleting/i);
  });
});
