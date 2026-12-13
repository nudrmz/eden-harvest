import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECKOUT_CURRENCIES, COMMISSION_RATE, newOrderNumber, orderAmounts, roundMoney } from "@/lib/orders/config";
import { initializeTransaction } from "@/lib/payments/paystack";
import { isOutsideNigeria, parseRates, priceDelivery, sameStateName, unitWeightKg } from "@/lib/delivery/rates";
import { itemsKey, latestQuotes, quoteIsLive, type DeliveryQuote } from "@/lib/delivery/quotes";

/**
 * Prices a basket from the database: never trusts the browser's prices.
 *
 * Delivery is worked out once per farm, since one farmer sends one parcel:
 *  - farms with a rate card: from the buyer's state and the parcel's weight;
 *    if it can't be priced, the buyer asks the farm for a delivery quote first;
 *  - farms without one: the highest delivery fee on their listings (the old
 *    flat fee), until they set up rates.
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
  weightKg: number | null;
  /** Delivery charged on this line (the farm's fee sits on one line only). */
  chargedDelivery: number;
  subtotal: number;
  total: number;
  commission: number;
  sellerPayout: number;
  currency: string;
}

export type FarmDeliveryMode = "fixed" | "flat" | "quoted" | "unavailable" | "quote_requested" | "needs_state";

export interface BasketFarm {
  sellerId: string;
  farmName: string;
  farmState: string | null;
  deliveryNote: string | null;
  lines: BasketLine[];
  produce: number;
  delivery: number;
  deliveryMode: FarmDeliveryMode;
  /** Why delivery isn't available, or which zone the price is for. */
  deliveryDetail: string | null;
  weightKg: number | null;
  /** The buyer can ask this farm for a delivery quote. */
  canRequestQuote: boolean;
  /** The farm's quote being used, or waited on. */
  quote: { id: string; status: string; amount: number | null; expiresAt: string | null; note: string | null } | null;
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
  /** Some farms price by state: the buyer must choose theirs. */
  needsState: boolean;
  /** A farm can't be paid for yet (no state, no delivery price, or waiting on a quote). */
  blocked: boolean;
  /** The database has the delivery-rates update. */
  ratesSupported: boolean;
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
  buyerSellerId: string | null,
  buyerStateRaw?: string | null,
  buyerId?: string | null
): Promise<PricedBasket> {
  const buyerState = (buyerStateRaw ?? "").trim().slice(0, 80);
  const problems: BasketProblem[] = [];
  const result: PricedBasket = {
    farms: [],
    problems,
    currency: "NGN",
    produce: 0,
    delivery: 0,
    total: 0,
    needsState: false,
    blocked: false,
    ratesSupported: true
  };
  if (!items.length) return result;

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
  let sellers: Record<string, unknown>[] = [];
  if (sellerIds.length) {
    const withRates = await admin
      .from("seller_profiles")
      .select("id, farm_name, state_region, verification_status, is_verified, delivery_rates")
      .in("id", sellerIds);
    if (withRates.error) {
      // Before the delivery-rates database update: everyone uses flat fees.
      result.ratesSupported = false;
      const plain = await admin
        .from("seller_profiles")
        .select("id, farm_name, state_region, verification_status, is_verified")
        .in("id", sellerIds);
      sellers = (plain.data ?? []) as Record<string, unknown>[];
    } else {
      sellers = (withRates.data ?? []) as Record<string, unknown>[];
    }
  }
  const sellerById = new Map(sellers.map((s) => [s.id as string, s]));

  const farms = new Map<string, BasketFarm>();
  const flatFees = new Map<string, { fee: number; note: string | null }>();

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
        farmState: (s?.state_region as string | null) ?? null,
        deliveryNote: null,
        lines: [],
        produce: 0,
        delivery: 0,
        deliveryMode: "flat",
        deliveryDetail: null,
        weightKg: 0,
        canRequestQuote: false,
        quote: null
      });
    }
    const fee = Math.max(Number(l.delivery_fee) || 0, 0);
    const prev = flatFees.get(sellerId);
    if (!prev || fee > prev.fee) flatFees.set(sellerId, { fee, note: (l.delivery_note as string | null) ?? prev?.note ?? null });
    else if (!prev.note && l.delivery_note) prev.note = l.delivery_note as string;

    const perUnit = unitWeightKg(l.unit as string);
    farms.get(sellerId)!.lines.push({
      listingId: l.id,
      sellerId,
      productName: l.product_name,
      unit: l.unit,
      unitPrice: Number(l.price_local),
      quantity: item.quantity,
      minOrder,
      photoUrl: (l.photo_url as string | null) ?? null,
      weightKg: perUnit === null ? null : Math.round(perUnit * item.quantity * 1000) / 1000,
      chargedDelivery: 0,
      subtotal: 0,
      total: 0,
      commission: 0,
      sellerPayout: 0,
      currency
    });
  }

  const quotes: Map<string, DeliveryQuote> =
    buyerId && result.ratesSupported ? await latestQuotes(admin, buyerId, [...farms.keys()]) : new Map();

  for (const farm of farms.values()) {
    const flat = flatFees.get(farm.sellerId) ?? { fee: 0, note: null };
    farm.deliveryNote = flat.note;
    farm.weightKg = farm.lines.some((l) => l.weightKg === null)
      ? null
      : Math.round(farm.lines.reduce((sum, l) => sum + (l.weightKg ?? 0), 0) * 1000) / 1000;

    const rates = result.ratesSupported ? parseRates(sellerById.get(farm.sellerId)?.delivery_rates) : null;
    let fee = 0;

    // Can't be priced automatically: use the farm's quote if it still matches.
    const applyQuote = (reason: string) => {
      farm.deliveryMode = "unavailable";
      farm.deliveryDetail = reason;
      farm.canRequestQuote = result.ratesSupported;
      const q = quotes.get(farm.sellerId);
      if (!q) return;
      const matches = itemsKey(q.items) === itemsKey(farm.lines) && sameStateName(q.buyer_state, buyerState);
      if (matches && quoteIsLive(q)) {
        farm.deliveryMode = "quoted";
        fee = Number(q.amount) || 0;
        farm.deliveryDetail = `Quoted by ${farm.farmName}`;
        farm.canRequestQuote = false;
      } else if (matches && q.status === "requested") {
        farm.deliveryMode = "quote_requested";
        farm.deliveryDetail = `Waiting for ${farm.farmName} to send a delivery price.`;
        farm.canRequestQuote = false;
      } else if (matches && q.status === "declined") {
        farm.deliveryDetail = `${farm.farmName} can't deliver this order${q.seller_note ? `: ${q.seller_note}` : "."}`;
      } else if (matches && q.status === "quoted") {
        farm.deliveryDetail = `${farm.farmName}'s delivery price has expired. Ask again for a new one.`;
      } else if (q.status === "quoted" || q.status === "requested") {
        farm.deliveryDetail = `${reason} Your basket or delivery place has changed since you asked ${farm.farmName} for a price, so ask again.`;
      }
      if (matches || q.status !== "declined") {
        farm.quote = { id: q.id, status: q.status, amount: q.amount, expiresAt: q.expires_at, note: q.seller_note };
      }
    };

    if (buyerState && isOutsideNigeria(buyerState)) {
      // International delivery: every farm prices it themselves.
      applyQuote(
        result.ratesSupported
          ? "Delivery outside Nigeria is priced by the farm."
          : "Delivery outside Nigeria isn't available yet. Message the farm to arrange it."
      );
    } else if (!rates) {
      farm.deliveryMode = "flat";
      fee = flat.fee;
    } else if (!buyerState) {
      farm.deliveryMode = "needs_state";
      farm.deliveryDetail = "Choose the delivery state to see delivery.";
      result.needsState = true;
    } else {
      const price = priceDelivery(rates, farm.farmState, buyerState, farm.weightKg);
      if (price.mode === "fixed") {
        farm.deliveryMode = "fixed";
        fee = price.fee;
        farm.deliveryDetail = price.zone === "same" ? `Within ${farm.farmState ?? "the farm's state"}` : `To ${buyerState}`;
      } else {
        applyQuote(price.reason);
      }
    }

    // The farm's delivery fee goes on one line: the heaviest.
    const carrier = farm.lines.reduce((a, b) => ((b.weightKg ?? 0) > (a.weightKg ?? 0) ? b : a), farm.lines[0]);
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
    result.produce = roundMoney(result.produce + farm.produce);
    result.delivery = roundMoney(result.delivery + fee);
  }

  result.farms = [...farms.values()];
  result.blocked = result.farms.some((f) => ["needs_state", "unavailable", "quote_requested"].includes(f.deliveryMode));
  result.total = roundMoney(result.produce + result.delivery);
  return result;
}

export interface CheckoutInput {
  items: BasketInput[];
  buyerState: string | null;
  deliveryName: string;
  deliveryPhone: string;
  deliveryAddress: string;
  buyerNote: string | null;
}

export type CheckoutResult =
  | { ok: true; checkoutReference: string; paymentUrl: string; orderIds: string[] }
  | { ok: false; status: number; error: string; problems?: BasketProblem[] };

/**
 * Creates one unpaid order per basket line and opens ONE Paystack payment for
 * them all. Used by the basket and by "Buy now" (a basket of one).
 */
export async function createCheckout(
  admin: SupabaseClient,
  user: { id: string; email?: string | null },
  buyerSellerId: string | null,
  input: CheckoutInput,
  origin: string
): Promise<CheckoutResult> {
  if (!input.deliveryName || !input.deliveryPhone || input.deliveryAddress.length < 8) {
    return { ok: false, status: 400, error: "Add a name, phone number and full delivery address." };
  }
  const basket = await priceBasket(admin, input.items, buyerSellerId, input.buyerState, user.id);
  if (basket.problems.length) {
    return { ok: false, status: 400, error: basket.problems[0].message, problems: basket.problems };
  }
  if (basket.needsState) return { ok: false, status: 400, error: "Choose the delivery state so we can work out delivery." };
  const stuck = basket.farms.find((f) => f.deliveryMode === "unavailable" || f.deliveryMode === "quote_requested");
  if (stuck) {
    return {
      ok: false,
      status: 400,
      error:
        stuck.deliveryMode === "quote_requested"
          ? `Waiting for ${stuck.farmName}'s delivery price before you can pay.`
          : `Ask ${stuck.farmName} for a delivery price first, or remove their items.`
    };
  }
  const lines = basket.farms.flatMap((f) => f.lines);
  if (!lines.length) return { ok: false, status: 400, error: "Your basket is empty." };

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
    delivery_name: input.deliveryName,
    delivery_phone: input.deliveryPhone,
    delivery_address: input.deliveryAddress,
    buyer_note: input.buyerNote,
    // Columns from the delivery-rates database update.
    ...(basket.ratesSupported ? { delivery_state: input.buyerState || null } : {})
  }));

  const { data: orders, error } = await admin.from("orders").insert(rows).select("id");
  if (error || !orders?.length) {
    const missingColumn = /checkout_reference|delivery_state/.test(error?.message ?? "");
    return {
      ok: false,
      status: 500,
      error: missingColumn
        ? "Checkout needs a database update. An admin should open Admin → Set up database."
        : (error?.message ?? "Couldn't create the order.")
    };
  }

  // Tie any farm quotes used to this payment; they're marked accepted once it's paid.
  const quoteIds = basket.farms.filter((f) => f.deliveryMode === "quoted" && f.quote).map((f) => f.quote!.id);
  if (quoteIds.length) {
    await admin.from("delivery_quotes").update({ checkout_reference: checkoutRef }).in("id", quoteIds);
  }

  try {
    const pay = await initializeTransaction({
      email: user.email ?? "",
      amount: basket.total,
      currency: basket.currency,
      reference: checkoutRef,
      callbackUrl: `${origin}/api/orders/verify`,
      metadata: {
        checkout_reference: checkoutRef,
        orders: orders.length,
        farms: basket.farms.map((f) => f.farmName).join(", ")
      }
    });
    return { ok: true, checkoutReference: checkoutRef, paymentUrl: pay.authorization_url, orderIds: orders.map((o) => o.id as string) };
  } catch (err) {
    await admin.from("orders").update({ status: "cancelled" }).eq("checkout_reference", checkoutRef);
    return { ok: false, status: 502, error: err instanceof Error ? err.message : "Payment couldn't start." };
  }
}
