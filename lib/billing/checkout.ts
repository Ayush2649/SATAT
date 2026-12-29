/** Browser side of buying a pass: load Razorpay Checkout, take the payment, have the server confirm it. */
import type { PassId, ProStatus } from "@/lib/billing/passes";
import { PASSES } from "@/lib/billing/passes";
import { inPlayApp } from "@/lib/playApp";
import { PLAY_PRO_NOTE } from "@/lib/pricing";
import { absoluteUrl } from "@/lib/site";

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

interface RazorpayResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RazorpayInstance { open(): void; on(event: string, cb: (r: unknown) => void): void }
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

let loading: Promise<void> | null = null;

function loadCheckout(): Promise<void> {
  if ((window as unknown as { Razorpay?: RazorpayCtor }).Razorpay) return Promise.resolve();
  if (!loading) {
    loading = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = CHECKOUT_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { loading = null; s.remove(); reject(new Error("load")); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

export type BuyResult =
  | { outcome: "paid"; status: ProStatus }
  /** Paid, but Razorpay hasn't collected the money yet: Pro follows by itself. */
  | { outcome: "pending" }
  | { outcome: "closed" }
  | { outcome: "error"; message: string };

const messageFrom = async (res: Response, fallback: string) =>
  ((await res.json().catch(() => null)) as { error?: string } | null)?.error || fallback;

export async function buyPass(passId: PassId): Promise<BuyResult> {
  // The buttons are hidden there; this makes sure Razorpay can never open in the Google Play app.
  if (inPlayApp()) return { outcome: "error", message: PLAY_PRO_NOTE };
  try {
    await loadCheckout();
  } catch {
    return { outcome: "error", message: "We couldn't open the payment window. Check your connection and try again." };
  }

  let order: { orderId: string; amount: number; currency: string; keyId: string };
  try {
    const res = await fetch("/api/billing/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passId }) });
    if (!res.ok) return { outcome: "error", message: await messageFrom(res, "We couldn't start the payment. You have not been charged.") };
    order = await res.json();
  } catch {
    return { outcome: "error", message: "We couldn't start the payment. You have not been charged." };
  }

  const Razorpay = (window as unknown as { Razorpay: RazorpayCtor }).Razorpay;
  return new Promise<BuyResult>(resolve => {
    let settled = false;
    const finish = (r: BuyResult) => { if (!settled) { settled = true; resolve(r); } };
    const rzp = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: "SATAT",
      description: PASSES[passId].label,
      // Without this Razorpay shows a plain "S".
      image: absoluteUrl("/satat-icon-light-512.png"),
      theme: { color: "#2D6A4F" },
      modal: { ondismiss: () => finish({ outcome: "closed" }) },
      handler: async (r: RazorpayResponse) => {
        try {
          const res = await fetch("/api/billing/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) });
          if (!res.ok) return finish({ outcome: "error", message: await messageFrom(res, "Your payment went through, but we couldn't switch Pro on yet. It will switch on within a few minutes.") });
          if (res.status === 202) return finish({ outcome: "pending" });
          finish({ outcome: "paid", status: (await res.json()) as ProStatus });
        } catch {
          finish({ outcome: "error", message: "Your payment went through, but we couldn't switch Pro on yet. It will switch on within a few minutes." });
        }
      },
    });
    rzp.open();
  });
}
