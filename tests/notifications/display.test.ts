import { describe, it, expect, vi } from "vitest";
import { displayNotification, safeAppPath, type NotificationEnv } from "@/lib/notifications/display";

const env = (over: Partial<NotificationEnv> = {}): NotificationEnv => ({
  permission: () => "granted",
  getRegistration: async () => undefined,
  ...over,
});

describe("displayNotification", () => {
  it("uses the service worker registration when available (Android/iOS path)", async () => {
    const showNotification = vi.fn(async () => {});
    const construct = vi.fn();
    const how = await displayNotification(
      { title: "Lunch", body: "Log it", url: "/dashboard/diet", tag: "meal-lunch" },
      env({ getRegistration: async () => ({ showNotification }), construct })
    );
    expect(how).toBe("service-worker");
    expect(showNotification).toHaveBeenCalledWith(
      "Lunch",
      expect.objectContaining({ body: "Log it", tag: "meal-lunch", data: { url: "/dashboard/diet" } })
    );
    expect(construct).not.toHaveBeenCalled();
  });

  it("does not throw when the constructor is illegal (Android Chrome without a worker)", async () => {
    const how = await displayNotification(
      { title: "x", body: "y" },
      env({
        construct: () => {
          throw new TypeError("Illegal constructor");
        },
      })
    );
    expect(how).toBeNull();
  });

  it("falls back to the constructor on desktop without a worker", async () => {
    const notif = { onclick: null as unknown, close: vi.fn() };
    const navigate = vi.fn();
    const how = await displayNotification(
      { title: "x", body: "y", url: "/dashboard/tasks" },
      env({ construct: () => notif, navigate })
    );
    expect(how).toBe("constructor");
    (notif.onclick as () => void)();
    expect(navigate).toHaveBeenCalledWith("/dashboard/tasks");
    expect(notif.close).toHaveBeenCalled();
  });

  it("does nothing without permission", async () => {
    const showNotification = vi.fn();
    expect(
      await displayNotification(
        { title: "x", body: "y" },
        env({ permission: () => "denied", getRegistration: async () => ({ showNotification }) })
      )
    ).toBeNull();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it("replaces off-site urls with /dashboard", async () => {
    const showNotification = vi.fn(async () => {});
    await displayNotification(
      { title: "x", body: "y", url: "https://evil.example" },
      env({ getRegistration: async () => ({ showNotification }) })
    );
    expect((showNotification.mock.calls[0] as any)[1].data).toEqual({ url: "/dashboard" });
  });
});

describe("safeAppPath", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["//evil.com", null],
    ["https://evil.com", null],
    ["/\\evil.com", null],
    [42, null],
  ])("%s -> %s", (input, expected) => {
    expect(safeAppPath(input)).toBe(expected);
  });
});
