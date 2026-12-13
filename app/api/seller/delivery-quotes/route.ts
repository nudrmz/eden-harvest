import { NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { unitWeightKg } from "@/lib/delivery/rates";
import type { DeliveryQuote } from "@/lib/delivery/quotes";

export const dynamic = "force-dynamic";

/** Farmer: delivery price requests from buyers, newest first. */
export async function GET() {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin || !sellerId) return NextResponse.json({ error: "Seller sign-in required." }, { status: 401 });
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("delivery_quotes")
    .select("*")
    .eq("seller_id", sellerId)
    .in("status", ["requested", "quoted", "declined", "accepted"])
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    return NextResponse.json({ error: "Delivery quotes need a database update (Admin → Set up database)." }, { status: 503 });
  }
  const quotes = (data ?? []) as DeliveryQuote[];
  const ids = [...new Set(quotes.flatMap((q) => q.items.map((i) => i.listingId)))];
  const { data: listings } = ids.length
    ? await admin.from("listings").select("id, product_name, unit").in("id", ids)
    : { data: [] as { id: string; product_name: string; unit: string }[] };
  const byId = new Map((listings ?? []).map((l) => [l.id as string, l]));
  const { data: farm } = await admin.from("seller_profiles").select("state_region").eq("id", sellerId).maybeSingle();

  return NextResponse.json(
    {
      farmState: farm?.state_region ?? null,
      quotes: quotes.map((q) => ({
        id: q.id,
        status: q.status,
        buyerState: q.buyer_state,
        buyerArea: q.buyer_area,
        buyerNote: q.buyer_note,
        weightKg: q.weight_kg,
        amount: q.amount,
        currency: q.currency,
        sellerNote: q.seller_note,
        expiresAt: q.expires_at,
        createdAt: q.created_at,
        items: q.items.map((i) => {
          const l = byId.get(i.listingId);
          const w = l ? unitWeightKg(l.unit as string) : null;
          return {
            productName: (l?.product_name as string) ?? "Item",
            unit: (l?.unit as string) ?? "",
            quantity: i.quantity,
            weightKg: w === null ? null : Math.round(w * i.quantity * 1000) / 1000
          };
        })
      }))
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
