import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanBasketInput, priceBasket } from "@/lib/basket/server";
import { orderContext } from "@/lib/orders/auth";

export const dynamic = "force-dynamic";

/** Prices the basket the browser holds, with up-to-date prices and delivery. */
export async function POST(request: NextRequest) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Server is not configured." }, { status: 500 });
  const body = (await request.json().catch(() => ({}))) as { items?: unknown; state?: unknown };
  const { user, sellerId } = await orderContext();
  const state = typeof body.state === "string" ? body.state : null;
  const basket = await priceBasket(admin, cleanBasketInput(body.items), sellerId, state, user?.id ?? null);
  return NextResponse.json(basket, { headers: { "Cache-Control": "no-store" } });
}
