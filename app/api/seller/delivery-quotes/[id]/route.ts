import { NextRequest, NextResponse } from "next/server";
import { orderContext } from "@/lib/orders/auth";
import { QUOTE_VALID_DAYS, type DeliveryQuote } from "@/lib/delivery/quotes";
import { sendSimpleEmail } from "@/lib/notifications/email";
import { money } from "@/lib/orders/format";

export const dynamic = "force-dynamic";

/** Farmer: reply to a delivery price request, with a price or "can't deliver". */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, admin, sellerId } = await orderContext();
  if (!user || !admin || !sellerId) return NextResponse.json({ error: "Seller sign-in required." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; amount?: unknown; note?: unknown };
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;

  const { data } = await admin.from("delivery_quotes").select("*").eq("id", id).maybeSingle();
  const quote = data as DeliveryQuote | null;
  if (!quote || quote.seller_id !== sellerId) return NextResponse.json({ error: "Request not found." }, { status: 404 });
  if (!["requested", "quoted"].includes(quote.status)) {
    return NextResponse.json({ error: "This request is closed." }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  let update: Record<string, unknown>;
  let lines: string[];
  if (body.action === "decline") {
    update = { status: "declined", seller_note: note, amount: null, quoted_at: nowIso, expires_at: null, updated_at: nowIso };
    lines = [
      "The farm says it can't deliver your order" + (note ? `: ${note}` : "."),
      "You can remove those items from your basket or message the farm."
    ];
  } else {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0 || amount > 5_000_000) {
      return NextResponse.json({ error: "Enter the delivery price." }, { status: 400 });
    }
    const expires = new Date(Date.now() + QUOTE_VALID_DAYS * 24 * 60 * 60 * 1000);
    update = {
      status: "quoted",
      amount: Math.round(amount * 100) / 100,
      seller_note: note,
      quoted_at: nowIso,
      expires_at: expires.toISOString(),
      updated_at: nowIso
    };
    lines = [
      `The farm has sent a delivery price for your basket: ${money(amount, quote.currency)}.`,
      `Open your basket to pay. The price is held for ${QUOTE_VALID_DAYS} days.`
    ];
  }
  const { error } = await admin.from("delivery_quotes").update(update).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  try {
    const { data: buyer } = await admin.auth.admin.getUserById(quote.buyer_id);
    if (buyer.user?.email) {
      await sendSimpleEmail({
        to: buyer.user.email,
        name: (buyer.user.user_metadata?.full_name as string | undefined) ?? null,
        subject: body.action === "decline" ? "Update on your delivery request" : "Your delivery price is ready",
        lines,
        buttonLabel: "Open my basket",
        path: "/basket"
      });
    }
  } catch (err) {
    console.warn("quote reply email failed", err instanceof Error ? err.message : err);
  }
  return NextResponse.json({ ok: true });
}
