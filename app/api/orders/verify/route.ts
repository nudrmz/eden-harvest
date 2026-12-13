import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { confirmBasketPayment, confirmPayment } from "@/lib/orders/server";

export const dynamic = "force-dynamic";

/** Paystack sends the buyer back here after paying. */
export async function GET(request: NextRequest) {
  const reference = request.nextUrl.searchParams.get("reference") ?? request.nextUrl.searchParams.get("trxref");
  const admin = createAdminClient();
  if (!reference || !admin) return NextResponse.redirect(new URL("/orders", request.url));
  try {
    if (reference.startsWith("EHB-")) {
      const orders = await confirmBasketPayment(admin, reference);
      // "Buy now" is a basket of one: go straight to that order.
      if (orders.length === 1) return NextResponse.redirect(new URL(`/orders/${orders[0].id}?paid=1`, request.url));
      return NextResponse.redirect(new URL(`/orders?paid=${encodeURIComponent(reference)}`, request.url));
    }
    const order = await confirmPayment(admin, reference);
    if (order) return NextResponse.redirect(new URL(`/orders/${order.id}?paid=1`, request.url));
  } catch (error) {
    console.error("payment verify failed", error);
  }
  return NextResponse.redirect(new URL("/orders", request.url));
}
