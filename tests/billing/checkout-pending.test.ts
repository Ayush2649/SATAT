import { afterEach, describe, expect, it, vi } from "vitest";
import { buyPass } from "@/lib/billing/checkout";

/** What the buyer is told after Razorpay's window closes, for each answer our server can give. */
const buy = async (verify: Response) => {
  vi.stubGlobal("window", {
    Razorpay: class { constructor(private o: any) {} open() { void this.o.handler({ razorpay_order_id: "o", razorpay_payment_id: "p", razorpay_signature: "s" }); } on() {} },
  });
  vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/order") ? Response.json({ orderId: "o", amount: 5900, currency: "INR", keyId: "k" }) : verify));
  return buyPass("pro");
};

describe("after paying", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("collected: Pro is on", async () => {
    expect(await buy(Response.json({ ok: true, plan: "pro" }))).toMatchObject({ outcome: "paid", status: { plan: "pro" } });
  });
  it("not collected yet: pending, never shown as Pro", async () => {
    expect(await buy(Response.json({ pending: true }, { status: 202 }))).toEqual({ outcome: "pending" });
  });
  it("refused: says why", async () => {
    expect(await buy(Response.json({ error: "This payment didn't go through." }, { status: 400 }))).toEqual({ outcome: "error", message: "This payment didn't go through." });
  });
});
