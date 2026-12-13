import { NextRequest, NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { cleanBasketInput, createCheckout } from "@/lib/basket/server";
import { paystackKey } from "@/lib/payments/paystack";

export const dynamic = "force-dynamic";

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Checks out the whole basket with ONE Paystack payment. Each listing becomes
 * its own order (so each farm dispatches, gets confirmed and is paid out as
 * before), all sharing the basket's checkout reference.
 */
export async function POST(request: NextRequest) {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin) return NextResponse.json({ error: "Please sign in to buy." }, { status: 401 });
  if (!paystackKey()) return NextResponse.json({ error: "Payments aren't switched on yet." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await createCheckout(
    admin,
    user,
    sellerId,
    {
      items: cleanBasketInput(body.items),
      buyerState: clean(body.state, 80) || null,
      deliveryName: clean(body.deliveryName, 120),
      deliveryPhone: clean(body.deliveryPhone, 40),
      deliveryAddress: clean(body.deliveryAddress, 500),
      buyerNote: clean(body.note, 500) || null
    },
    request.nextUrl.origin
  );
  if (!result.ok) return NextResponse.json({ error: result.error, problems: result.problems }, { status: result.status });
  return NextResponse.json({ checkoutReference: result.checkoutReference, paymentUrl: result.paymentUrl });
}
