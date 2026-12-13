import { NextRequest, NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { cleanBasketInput, priceBasket } from "@/lib/basket/server";
import { sendSimpleEmail } from "@/lib/notifications/email";
import { isOutsideNigeria } from "@/lib/delivery/rates";

export const dynamic = "force-dynamic";

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Buyer: ask a farm for a delivery price for the items in their basket from
 * that farm. Nothing is paid until the farm replies and the buyer checks out.
 */
export async function POST(request: NextRequest) {
  const { user, admin, sellerId: ownSellerId } = await orderContext();
  if (!user || !admin) return NextResponse.json({ error: "Please sign in to ask for a delivery price." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const sellerId = clean(body.sellerId, 64);
  const state = clean(body.state, 80);
  const area = clean(body.area, 300) || null;
  const note = clean(body.note, 300) || null;
  if (!sellerId) return NextResponse.json({ error: "Missing farm." }, { status: 400 });
  if (!state) return NextResponse.json({ error: "Choose the delivery state first." }, { status: 400 });
  if (isOutsideNigeria(state) && !area) {
    return NextResponse.json({ error: "Tell the farm which country and city to deliver to." }, { status: 400 });
  }

  const basket = await priceBasket(admin, cleanBasketInput(body.items), ownSellerId, state, user.id);
  const farm = basket.farms.find((f) => f.sellerId === sellerId);
  if (!farm || !farm.lines.length) return NextResponse.json({ error: "None of these items are from that farm." }, { status: 400 });
  if (!farm.canRequestQuote) {
    return NextResponse.json({ error: "This farm's delivery is already priced, or a request is waiting." }, { status: 400 });
  }

  // One open request per buyer and farm: a new one replaces the old.
  await admin
    .from("delivery_quotes")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("buyer_id", user.id)
    .eq("seller_id", sellerId)
    .in("status", ["requested", "quoted"]);

  const { data: quote, error } = await admin
    .from("delivery_quotes")
    .insert({
      buyer_id: user.id,
      seller_id: sellerId,
      buyer_state: state,
      buyer_area: area,
      buyer_note: note,
      items: farm.lines.map((l) => ({ listingId: l.listingId, quantity: l.quantity })),
      weight_kg: farm.weightKg,
      currency: basket.currency
    })
    .select("id")
    .single();
  if (error || !quote) {
    const missing = /delivery_quotes/.test(error?.message ?? "");
    return NextResponse.json(
      { error: missing ? "Delivery quotes need a database update (Admin → Set up database)." : (error?.message ?? "Couldn't send the request.") },
      { status: 500 }
    );
  }

  // Let the farmer know by email (if email is set up).
  try {
    const { data: profile } = await admin.from("seller_profiles").select("user_id, farm_name").eq("id", sellerId).maybeSingle();
    if (profile?.user_id) {
      const { data: owner } = await admin.auth.admin.getUserById(profile.user_id as string);
      const email = owner.user?.email;
      if (email) {
        const items = farm.lines.map((l) => `${l.quantity} × ${l.productName}`).join(", ");
        await sendSimpleEmail({
          to: email,
          name: (owner.user?.user_metadata?.full_name as string | undefined) ?? null,
          subject: "A buyer is asking for a delivery price",
          lines: [
            `A buyer ${isOutsideNigeria(state) ? `abroad (${area ?? "country not given"})` : `in ${state}`} wants to order from ${profile.farm_name ?? "your farm"}: ${items}.`,
            "Please send them a delivery price so they can pay. They can't check out until you reply."
          ],
          buttonLabel: "Send a delivery price",
          path: "/seller/quotes"
        });
      }
    }
  } catch (err) {
    console.warn("quote request email failed", err instanceof Error ? err.message : err);
  }

  return NextResponse.json({ ok: true, id: quote.id });
}
