import { NextRequest, NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { cleanBasketInput, priceBasket } from "@/lib/basket/server";
import { COMMISSION_RATE, newOrderNumber } from "@/lib/orders/config";
import { initializeTransaction, paystackKey } from "@/lib/payments/paystack";

export const dynamic = "force-dynamic";

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Checks out the whole basket with ONE Paystack payment. Each listing becomes
 * its own order (so each farm dispatches, gets confirmed and is paid out as
 * today), all sharing the basket's checkout reference.
 */
export async function POST(request: NextRequest) {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin) return NextResponse.json({ error: "Please sign in to buy." }, { status: 401 });
  if (!paystackKey()) return NextResponse.json({ error: "Payments aren't switched on yet." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const deliveryName = clean(body.deliveryName, 120);
  const deliveryPhone = clean(body.deliveryPhone, 40);
  const deliveryAddress = clean(body.deliveryAddress, 500);
  const buyerNote = clean(body.note, 500) || null;
  if (!deliveryName || !deliveryPhone || deliveryAddress.length < 8) {
    return NextResponse.json({ error: "Add a name, phone number and full delivery address." }, { status: 400 });
  }

  const basket = await priceBasket(admin, cleanBasketInput(body.items), sellerId);
  if (basket.problems.length) {
    return NextResponse.json({ error: "Some items need attention first.", problems: basket.problems }, { status: 400 });
  }
  const lines = basket.farms.flatMap((f) => f.lines);
  if (!lines.length) return NextResponse.json({ error: "Your basket is empty." }, { status: 400 });

  const checkoutRef = newOrderNumber().replace(/^EH-/, "EHB-");
  const rows = lines.map((line) => ({
    order_number: newOrderNumber(),
    buyer_id: user.id,
    seller_id: line.sellerId,
    listing_id: line.listingId,
    product_name: line.productName,
    quantity: line.quantity,
    unit: line.unit,
    unit_price: line.unitPrice,
    subtotal: line.subtotal,
    delivery_fee: line.chargedDelivery,
    total: line.total,
    currency: line.currency,
    commission_rate: COMMISSION_RATE,
    commission_amount: line.commission,
    seller_payout: line.sellerPayout,
    payment_provider: "paystack",
    payment_reference: null,
    checkout_reference: checkoutRef,
    delivery_name: deliveryName,
    delivery_phone: deliveryPhone,
    delivery_address: deliveryAddress,
    buyer_note: buyerNote
  }));

  const { data: orders, error } = await admin.from("orders").insert(rows).select("id");
  if (error || !orders?.length) {
    const missingColumn = /checkout_reference/.test(error?.message ?? "");
    return NextResponse.json(
      {
        error: missingColumn
          ? "Basket checkout needs a database update. An admin should open Admin → Set up database."
          : error?.message ?? "Couldn't create the orders."
      },
      { status: 500 }
    );
  }

  try {
    const pay = await initializeTransaction({
      email: user.email ?? "",
      amount: basket.total,
      currency: basket.currency,
      reference: checkoutRef,
      callbackUrl: `${request.nextUrl.origin}/api/orders/verify`,
      metadata: { checkout_reference: checkoutRef, orders: orders.length, farms: basket.farms.map((f) => f.farmName).join(", ") }
    });
    return NextResponse.json({ checkoutReference: checkoutRef, paymentUrl: pay.authorization_url });
  } catch (err) {
    await admin.from("orders").update({ status: "cancelled" }).eq("checkout_reference", checkoutRef);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Payment couldn't start." }, { status: 502 });
  }
}
