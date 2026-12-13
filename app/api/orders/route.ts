import { NextRequest, NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { paystackKey } from "@/lib/payments/paystack";
import { createCheckout } from "@/lib/basket/server";
import { sweepOrders } from "@/lib/orders/server";

export const dynamic = "force-dynamic";

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * "Buy now": a basket of one. Checks the listing, works out delivery, creates
 * the order unpaid and returns the Paystack payment page.
 */
export async function POST(request: NextRequest) {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin) return NextResponse.json({ error: "Please sign in to buy." }, { status: 401 });
  if (!paystackKey()) return NextResponse.json({ error: "Payments aren't switched on yet." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const listingId = clean(body.listingId, 64);
  const quantity = Number(body.quantity);
  if (!listingId || !Number.isFinite(quantity) || quantity <= 0) {
    return NextResponse.json({ error: "Choose how many you want." }, { status: 400 });
  }
  const result = await createCheckout(
    admin,
    user,
    sellerId,
    {
      items: [{ listingId, quantity }],
      buyerState: clean(body.state, 80) || null,
      deliveryName: clean(body.deliveryName, 120),
      deliveryPhone: clean(body.deliveryPhone, 40),
      deliveryAddress: clean(body.deliveryAddress, 500),
      buyerNote: clean(body.note, 500) || null
    },
    request.nextUrl.origin
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ orderId: result.orderIds[0], paymentUrl: result.paymentUrl });
}

/** The signed-in user's orders: as a buyer, and as a farmer if they sell. */
export async function GET() {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  await sweepOrders(admin).catch(() => undefined);

  const baseCols =
    "id, order_number, product_name, quantity, unit, total, currency, status, payout_status, seller_payout, created_at, paid_at, dispatched_at, seller_id, buyer_id";
  const load = (cols: string) =>
    Promise.all([
      admin.from("orders").select(cols).eq("buyer_id", user.id).neq("status", "pending_payment").order("created_at", { ascending: false }).limit(100),
      sellerId
        ? admin.from("orders").select(cols).eq("seller_id", sellerId).not("status", "in", "(pending_payment,cancelled)").order("created_at", { ascending: false }).limit(100)
        : Promise.resolve({ data: [], error: null })
    ]);
  // checkout_reference arrives with the basket database update; work without it until then.
  let [boughtRes, soldRes] = await load(`${baseCols}, checkout_reference`);
  if (boughtRes.error || soldRes.error) [boughtRes, soldRes] = await load(baseCols);
  const bought = (boughtRes.data ?? []) as unknown as Record<string, unknown>[];
  const sold = (soldRes.data ?? []) as unknown as Record<string, unknown>[];
  const sellerIds = [...new Set((bought ?? []).map((o) => o.seller_id as string))];
  const { data: farms } = sellerIds.length
    ? await admin.from("seller_profiles").select("id, farm_name").in("id", sellerIds)
    : { data: [] as { id: string; farm_name: string }[] };
  const farmName = new Map((farms ?? []).map((f) => [f.id as string, f.farm_name as string]));
  return NextResponse.json(
    {
      isSeller: Boolean(sellerId),
      bought: (bought ?? []).map((o) => ({ ...o, farm_name: farmName.get(o.seller_id as string) ?? null })),
      sold: sold ?? []
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
