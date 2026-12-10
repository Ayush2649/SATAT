import { describe, it, expect } from "vitest";
import nextConfig, { securityHeaders } from "../../next.config.mjs";

describe("next.config security headers", () => {
  const byKey = Object.fromEntries(securityHeaders.map((h: { key: string; value: string }) => [h.key, h.value]));

  it("sets the baseline headers", () => {
    expect(byKey["X-Content-Type-Options"]).toBe("nosniff");
    expect(byKey["X-Frame-Options"]).toBe("DENY");
    expect(byKey["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(byKey["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(byKey["Strict-Transport-Security"]).toMatch(/max-age=\d+/);
  });

  it("keeps microphone and camera available to the app itself", () => {
    expect(byKey["Permissions-Policy"]).toContain("microphone=(self)");
    expect(byKey["Permissions-Policy"]).toContain("camera=(self)");
  });

  it("applies headers to every route and never caches the service worker", async () => {
    const rules = await nextConfig.headers!();
    expect(rules.find((r: any) => r.source === "/:path*")?.headers).toBe(securityHeaders);
    const sw = rules.find((r: any) => r.source === "/sw.js");
    expect(sw?.headers).toContainEqual({ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" });
  });
});
