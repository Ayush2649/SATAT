import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as any).React = React;

const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: {}, default: {} }));
vi.mock("@/lib/owner/load", () => ({ loadOwnerReport: m.load }));

import { getServerSession } from "next-auth";
import OwnerPage from "@/app/dashboard/owner/page";
import { buildOwnerReport } from "@/lib/owner/report";

const signIn = (user: unknown) => vi.mocked(getServerSession).mockResolvedValue(user ? { user } as any : null);
const empty = () => ({ ...buildOwnerReport({ ownerId: "o", users: [], profiles: {}, usage: {}, billing: {} }, Date.now()), daily: [] });

beforeEach(() => { m.load.mockReset().mockResolvedValue(empty()); vi.stubEnv("OWNER_ACCOUNTS", "owner@example.com"); });

describe("/dashboard/owner", () => {
  it("is not found for everyone else, and reads nothing for them", async () => {
    for (const user of [null, { id: "2", email: "friend@example.com" }]) {
      signIn(user);
      await expect(OwnerPage()).rejects.toThrow("NOT_FOUND");
    }
    vi.stubEnv("OWNER_ACCOUNTS", "");
    signIn({ id: "1", email: "owner@example.com" });
    await expect(OwnerPage()).rejects.toThrow("NOT_FOUND");
    expect(m.load).not.toHaveBeenCalled();
  });
  it("opens for the owner, even with no users yet", async () => {
    signIn({ id: "1", email: "owner@example.com" });
    const html = renderToStaticMarkup(await OwnerPage());
    expect(m.load).toHaveBeenCalledWith("1", expect.any(Number));
    expect(html).toContain("No one else has signed in yet");
    expect(html).not.toMatch(/NaN|Infinity|undefined/);
  });
});
