import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/prototype/route";

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");

describe("phone home page: day timeline and month graph", () => {
  it("only uses photos that exist", () => {
    const photos = read("components/landing/mobile/MobileProblemSection.tsx").match(/\/(?:dishes|exercises)\/[\w/-]+\.webp/g) ?? [];
    expect(photos).toHaveLength(7);
    for (const p of photos) expect(existsSync(path.join(process.cwd(), "public", p)), p).toBe(true);
  });

  it("keeps the links the menu and footer point to", () => {
    expect(read("components/landing/mobile/MobileProblemSection.tsx")).toContain('id="rhythm"');
    expect(read("components/landing/mobile/MobileProgressSection.tsx")).toContain('id="proof"');
  });

  it("shows a streak number that matches the sample days", () => {
    const src = read("components/landing/mobile/MobileProgressSection.tsx");
    const list = (name: string) => JSON.parse(src.match(new RegExp(`${name} = (\\[[\\d, ]+\\])`))![1]) as number[];
    const logged = new Set([...list("FULL"), ...list("SOME")]);
    let run = 0;
    while (logged.has(31 - run)) run++;
    expect(src).toContain(`${run} days in a row`);
  });
});

describe("prototype page", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("opens on test deployments and stays out of search", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(await res.text()).toContain("Redesign prototype");
  });

  it("does not exist on the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await GET()).status).toBe(404);
  });
});
