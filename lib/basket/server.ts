import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECKOUT_CURRENCIES, orderAmounts, roundMoney } from "@/lib/orders/config";

/**
 * Prices a basket from the database: never trusts the browser's prices.
 * Delivery is charged once per farm (the highest delivery fee among that
 * farm's items), since one farmer sends one parcel.
 */

export interface BasketInput {
  listingId: string;
  quantity: number;
}

export interface BasketLine {
  listingId: string;
  sellerId: string;
  productName: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  minOrder: number;
  photoUrl: string | null;
  deliveryFee: number;
  /** Delivery charged on this line (the farm's fee sits on one line only). */
  chargedDelivery: number;
  subtotal: number;
  total: number;
  commission: number;
  sellerPayout: number;
  currency: string;
}

export interface BasketFarm {
  sellerId: string;
  farmName: string;
  deliveryNote: string | null;
  lines: BasketLine[];
  produce: number;
  delivery: number;
}

export interface BasketProblem {
  listingId: string;
  productName: string | null;
  message: string;
}

export interface PricedBasket {
  farms: BasketFarm[];
  problems: BasketProblem[];
  currency: string;
  produce: number;
  delivery: number;
  total: number;
}

export function cleanBasketInput(raw: unknown): BasketInput[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BasketInput[] = [];
  for (const item of raw.slice(0, 20)) {
    const id = typeof item?.listingId === "string" ? item.listingId.trim().slice(0, 64) : "";
    const qty = Number(item?.quantity);
    if (!id || seen.has(id) || !Number.isFinite(qty) || qty <= 0) continue;
    seen.add(id);
    out.push({ listingId: id, quantity: qty });
  }
  return out;
}

export async function priceBasket(
  admin: SupabaseClient,
  items: BasketInput[],
  buyerSellerId: string | null
): Promise<PricedBasket> {
  const problems: BasketProblem[] = [];
  const empty: PricedBasket = { farms: [], problems, currency: "NGN", produce: 0, delivery: 0, total: 0 };
  if (!items.length) return empty;

  const { data: listings } = await admin
    .from("listings")
    .select(
      "id, seller_id, product_name, price_local, price_currency_code, unit, min_order_quantity, is_active, delivery_fee, delivery_note, photo_url"
    )
    .in(
      "id",
      items.map((i) => i.listingId)
    );
  const byId = new Map((listings ?? []).map((l) => [l.id as string, l]));

  const sellerIds = [...new Set((listings ?? []).map((l) => l.seller_id as string))];
  const { data: sellers } = sellerIds.length
    ? await admin
        .from("seller_profiles")
        .select("id, farm_name, verification_status, is_verified")
        .in("id", sellerIds)
    : { data: [] as Record<string, unknown>[] };
  const sellerById = new Map((sellers ?? []).map((s) => [s.id as string, s]));

  const farms = new Map<string, BasketFarm>();
  const farmFees = new Map<string, { fee: number; note: string | null }>();

  for (const item of items) {
    const l = byId.get(item.listingId);
    if (!l || l.is_active === false) {
      problems.push({ listingId: item.listingId, productName: l ? (l.product_name as string) : null, message: "No longer available." });
      continue;
    }
    const s = sellerById.get(l.seller_id as string);
    const approved = s && (s.verification_status ? s.verification_status === "approved" : s.is_verified);
    if (!approved) {
      problems.push({ listingId: l.id, productName: l.product_name, message: "This farm isn't approved to sell yet." });
      continue;
    }
    if (buyerSellerId && l.seller_id === buyerSellerId) {
      problems.push({ listingId: l.id, productName: l.product_name, message: "You can't buy your own listing." });
      continue;
    }
    const currency = String(l.price_currency_code);
    if (!(CHECKOUT_CURRENCIES as readonly string[]).includes(currency)) {
      problems.push({ listingId: l.id, productName: l.product_name, message: "Only Naira listings can be bought in the app for now." });
      continue;
    }
    const minOrder = Number(l.min_order_quantity) || 1;
    if (item.quantity < minOrder) {
      problems.push({ listingId: l.id, productName: l.product_name, message: `The minimum order is ${minOrder} ${l.unit}.` });
    }

    const sellerId = l.seller_id as string;
    if (!farms.has(sellerId)) {
      farms.set(sellerId, {
        sellerId,
        farmName: (s?.farm_name as string) ?? "Farm",
        deliveryNote: null,
        lines: [],
        produce: 0,
        delivery: 0
      });
    }
    const fee = Math.max(Number(l.delivery_fee) || 0, 0);
    const prev = farmFees.get(sellerId);
    if (!prev || fee > prev.fee) farmFees.set(sellerId, { fee, note: (l.delivery_note as string | null) ?? prev?.note ?? null });
    else if (!prev.note && l.delivery_note) prev.note = l.delivery_note as string;

    farms.get(sellerId)!.lines.push({
      listingId: l.id,
      sellerId,
      productName: l.product_name,
      unit: l.unit,
      unitPrice: Number(l.price_local),
      quantity: item.quantity,
      minOrder,
      photoUrl: (l.photo_url as string | null) ?? null,
      deliveryFee: fee,
      chargedDelivery: 0,
      subtotal: 0,
      total: 0,
      commission: 0,
      sellerPayout: 0,
      currency
    });
  }

  let produce = 0;
  let delivery = 0;
  for (const farm of farms.values()) {
    const { fee, note } = farmFees.get(farm.sellerId) ?? { fee: 0, note: null };
    farm.deliveryNote = note;
    // The farm's delivery fee goes on the line with the highest fee, once.
    const carrier = farm.lines.reduce((a, b) => (b.deliveryFee > a.deliveryFee ? b : a), farm.lines[0]);
    for (const line of farm.lines) {
      line.chargedDelivery = line === carrier ? fee : 0;
      const a = orderAmounts(line.unitPrice, line.quantity, line.chargedDelivery);
      line.subtotal = a.subtotal;
      line.total = a.total;
      line.commission = a.commission;
      line.sellerPayout = a.sellerPayout;
      farm.produce = roundMoney(farm.produce + a.subtotal);
    }
    farm.delivery = fee;
    produce = roundMoney(produce + farm.produce);
    delivery = roundMoney(delivery + fee);
  }

  return {
    farms: [...farms.values()],
    problems,
    currency: "NGN",
    produce,
    delivery,
    total: roundMoney(produce + delivery)
  };
}
