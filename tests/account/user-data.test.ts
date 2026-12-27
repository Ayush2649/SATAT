import { describe, it, expect, vi } from "vitest";
import { exportUserData, deleteUserData, OWNED_BY_FIELD, KEYED_BY_USER_ID } from "@/lib/account/userData";
import { fakeDb, type Store } from "./fakeFirestore";

vi.stubEnv("NEXTAUTH_SECRET", "test-secret");

const A = "user-a", B = "user-b";
function seed(): Store {
  const s: Store = {};
  for (const name of OWNED_BY_FIELD) s[name] = { [`${name}-a1`]: { userId: A, n: 1 }, [`${name}-b1`]: { userId: B, n: 2 } };
  for (const name of KEYED_BY_USER_ID) s[name] = { [A]: { goal: "a" }, [B]: { goal: "b" } };
  s.healthTokens = { "secret-token-a": { userId: A, createdAt: 1 }, "secret-token-b": { userId: B } };
  s.aiUsage = { [A]: { day: "2026-12-15" }, [B]: { day: "2026-12-15" } };
  for (let i = 0; i < 450; i++) s.meals[`bulk-${i}`] = { userId: A, calories: i };
  return s;
}

describe("account data: export", () => {
  it("returns every collection's documents for this user only, without health token secrets", async () => {
    const out = await exportUserData(fakeDb(seed()) as any, A, new Date("2026-12-15T06:00:00Z"));
    expect(out.userId).toBe(A);
    expect(out.exportedAt).toBe("2026-12-15T06:00:00.000Z");
    expect(out.collections.meals).toHaveLength(451);
    expect(out.collections.tasks).toEqual([{ id: "tasks-a1", userId: A, n: 1 }]);
    expect(out.collections.userProfiles).toEqual([{ id: A, goal: "a" }]);
    expect(JSON.stringify(out)).not.toContain("user-b");
    expect(JSON.stringify(out)).not.toContain("secret-token");
    expect(out.collections.healthTokens).toEqual([{ userId: A, createdAt: 1 }]);
  });
});

describe("account data: delete", () => {
  it("removes all of this user's documents, in batches, and leaves other users alone", async () => {
    const store = seed();
    const counts = await deleteUserData(fakeDb(store) as any, A);
    expect(counts.meals).toBe(451);
    for (const name of OWNED_BY_FIELD) {
      expect(Object.values(store[name]).some(d => d.userId === A), name).toBe(false);
      expect(Object.values(store[name]).some(d => d.userId === B), name).toBe(true);
    }
    for (const name of KEYED_BY_USER_ID) { expect(store[name][A]).toBeUndefined(); expect(store[name][B]).toBeDefined(); }
    expect(store.aiUsage[A]).toBeUndefined();
    expect(store.aiUsage[B]).toBeDefined();
    expect(store.healthTokens["secret-token-b"]).toBeDefined();
  });
  it("covers every collection the code names, including ones only the server writes", async () => {
    const fs = await import("node:fs"), path = await import("node:path");
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
    const used = new Set<string>();
    for (const file of ["app", "components", "lib"].flatMap(files)) {
      const src = fs.readFileSync(file, "utf8");
      for (const m of Array.from(src.matchAll(/\bcollection\((?:db,\s*)?["'`](\w+)["'`]|\bdoc\(db,\s*["'](\w+)["']|\bCOLLECTION = "(\w+)"/g))) used.add(m[1] ?? m[2] ?? m[3]);
    }
    expect(used.size).toBeGreaterThan(15);
    // aiUsage holds only request counts: deleted with the account, not part of the download.
    // deletedAccounts is the one record deliberately kept (lib/account/deletedAccount.ts).
    expect(Array.from(used).filter(n => ![...OWNED_BY_FIELD, ...KEYED_BY_USER_ID, "aiUsage", "deletedAccounts"].includes(n))).toEqual([]);
  });
  it("covers every collection the Firestore rules know about", async () => {
    const fs = await import("node:fs");
    const rules = fs.readFileSync("firestore.rules", "utf8");
    const ruleCollections = Array.from(rules.matchAll(/match \/([a-zA-Z_]+)\/\{/g), m => m[1]).filter(n => n !== "databases");
    for (const name of ruleCollections) expect([...OWNED_BY_FIELD, ...KEYED_BY_USER_ID], name).toContain(name);
  });
});
