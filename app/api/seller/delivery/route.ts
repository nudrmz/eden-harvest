import { NextRequest, NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { parseRates, type DeliveryRates, type ZoneRate } from "@/lib/delivery/rates";

export const dynamic = "force-dynamic";

/** The farm's delivery rate card. */
export async function GET() {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin || !sellerId) return NextResponse.json({ error: "Seller sign-in required." }, { status: 401 });
  const { data, error } = await admin
    .from("seller_profiles")
    .select("state_region, delivery_rates")
    .eq("id", sellerId)
    .maybeSingle();
  if (error) {
    return NextResponse.json(
      { error: "Delivery rates need a database update. An admin should open Admin → Set up database." },
      { status: 503 }
    );
  }
  return NextResponse.json({ farmState: data?.state_region ?? null, rates: parseRates(data?.delivery_rates) });
}

function money(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 5_000_000 ? Math.round(n * 100) / 100 : null;
}

function zone(v: unknown): ZoneRate | null {
  if (!v || typeof v !== "object") return null;
  const z = v as Record<string, unknown>;
  const base = money(z.base);
  const perKg = money(z.perKg ?? 0);
  return base === null || perKg === null ? null : { base, perKg };
}

export async function PUT(request: NextRequest) {
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin || !sellerId) return NextResponse.json({ error: "Seller sign-in required." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.clear === true) {
    await admin.from("seller_profiles").update({ delivery_rates: null }).eq("id", sellerId);
    return NextResponse.json({ ok: true, rates: null });
  }
  const includedKg = Number(body.includedKg);
  const maxKgRaw = body.maxKg === null || body.maxKg === "" || body.maxKg === undefined ? null : Number(body.maxKg);
  const rates: DeliveryRates = {
    includedKg: Number.isFinite(includedKg) && includedKg >= 0 && includedKg <= 100_000 ? includedKg : 10,
    sameState: zone(body.sameState),
    otherStates: zone(body.otherStates),
    maxKg: maxKgRaw !== null && Number.isFinite(maxKgRaw) && maxKgRaw > 0 ? maxKgRaw : null
  };
  if (!rates.sameState && !rates.otherStates) {
    return NextResponse.json({ error: "Set a price for at least one area, or quote every delivery yourself." }, { status: 400 });
  }
  const { error } = await admin.from("seller_profiles").update({ delivery_rates: rates }).eq("id", sellerId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, rates });
}
