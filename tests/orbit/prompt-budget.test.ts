import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { fitSystemPrompt } from "@/lib/orbit/promptBudget";

describe("fitSystemPrompt", () => {
  it("returns context + directives untouched when within budget", () => {
    expect(fitSystemPrompt("ctx", "DIR", 100)).toBe("ctxDIR");
  });

  it("trims only the context and always keeps directives whole", () => {
    const out = fitSystemPrompt("c".repeat(20_000), "<<SCHEMA>>", 1_000, "[trim]");
    expect(out.length).toBeLessThanOrEqual(1_000);
    expect(out.endsWith("[trim]<<SCHEMA>>")).toBe(true);
  });

  it("keeps directives even when the budget is smaller than they are", () => {
    expect(fitSystemPrompt("context", "DIRECTIVES", 3, "")).toBe("DIRECTIVES");
  });
});

// ── Route level: a user with lots of pending tasks must still get the action schema ──

const { mockCall } = vi.hoisted(() => ({ mockCall: vi.fn() }));

vi.mock("@/lib/orbit/memoryStore", () => ({ readMemory: async () => ({ items: [], promises: [] }), changeMemory: async () => ({ remembered: [], forgotten: [] }) }));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => ({ user: { id: "u1", name: "Test User", email: "t@example.com" } })),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai/groq", () => ({ callTextWithFallback: mockCall }));
vi.mock("@/lib/orbit/contextEngine", () => ({
  buildOrbitContext: vi.fn(async () => ({
    profile: {},
    macroGoals: { calories: 2000, proteinG: 120, carbsG: 200, fatG: 60 },
    preferences: { timezone: "Asia/Kolkata" },
    meals: { all: [], today: [], recent: [] },
    workouts: { all: [], today: [] },
    tasks: { all: [], today: [] },
    habits: { all: [], today: [] },
    bodyWeightEntries: [],
  })),
}));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: {
    collection: () => ({
      where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }),
      get: async () => ({ docs: [] }),
      add: async () => ({ id: "x" }),
      doc: () => ({ get: async () => ({ exists: false }), update: async () => {}, set: async () => {} }),
    }),
  },
}));

import { POST } from "@/app/api/aria/route";

describe("/api/aria prompt assembly", () => {
  beforeEach(() => {
    mockCall.mockReset();
    mockCall.mockResolvedValue({ data: JSON.stringify({ reply: "ok" }) });
  });

  it("keeps the action schema when the task context overflows the budget", async () => {
    const pendingToday = Array.from({ length: 300 }, (_, i) => ({
      title: `A fairly long pending task title number ${i} for the overflow test`,
      priority: "high",
      projectName: "Workspace",
      dueDate: "2026-12-10",
    }));
    const req = new NextRequest("http://localhost/api/aria", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "what should I focus on today?" }],
        mode: "tasks",
        clientDate: "2026-12-10",
        taskContext: { pendingToday },
      }),
    });
    await POST(req);
    expect(mockCall).toHaveBeenCalled();
    const systemPrompt: string = mockCall.mock.calls[0][1].messages[0].content;
    expect(systemPrompt.length).toBeLessThanOrEqual(11_600);
    expect(systemPrompt).toContain("STRUCTURED ENTITY EXTRACTION & ACTIONS");
    expect(systemPrompt).toContain('"type": "create_task"');
    expect(systemPrompt).toContain("trimmed for token budget");
  });
});
