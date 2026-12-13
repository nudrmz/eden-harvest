import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Delivery quotes: when a farm's delivery can't be priced automatically, the
 * buyer sends that farm's basket items and the farmer replies with a price.
 * The quote is used at checkout while the items, quantities and state match.
 */

/** Days a farmer's quote stays valid. */
export const QUOTE_VALID_DAYS = 3;

export type QuoteStatus = "requested" | "quoted" | "declined" | "accepted" | "cancelled";

export interface DeliveryQuote {
  id: string;
  buyer_id: string;
  seller_id: string;
  buyer_state: string;
  buyer_area: string | null;
  buyer_note: string | null;
  items: { listingId: string; quantity: number }[];
  weight_kg: number | null;
  status: QuoteStatus;
  amount: number | null;
  currency: string;
  seller_note: string | null;
  quoted_at: string | null;
  expires_at: string | null;
  checkout_reference: string | null;
  created_at: string;
}

/** Same items and quantities, in any order. */
export function itemsKey(items: { listingId: string; quantity: number }[]): string {
  return items
    .map((i) => `${i.listingId}:${Number(i.quantity)}`)
    .sort()
    .join("|");
}

export function quoteIsLive(q: DeliveryQuote): boolean {
  return q.status === "quoted" && Boolean(q.expires_at) && new Date(q.expires_at as string).getTime() > Date.now();
}

/** The buyer's most recent quote with each of these farms. */
export async function latestQuotes(
  admin: SupabaseClient,
  buyerId: string,
  sellerIds: string[]
): Promise<Map<string, DeliveryQuote>> {
  const out = new Map<string, DeliveryQuote>();
  if (!sellerIds.length) return out;
  const { data, error } = await admin
    .from("delivery_quotes")
    .select("*")
    .eq("buyer_id", buyerId)
    .in("seller_id", sellerIds)
    .in("status", ["requested", "quoted", "declined"])
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return out;
  for (const q of (data ?? []) as DeliveryQuote[]) {
    if (!out.has(q.seller_id)) out.set(q.seller_id, q);
  }
  return out;
}
